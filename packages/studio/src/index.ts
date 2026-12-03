/**
 * Studio：把 v0.4 的几块能力拼成「一个可用的工作台」。
 *
 * 对上层暴露四件东西，正好对上三个参考项目的长板：
 *   画廊    ← dsh-images 的多模型产物与凭据（谁生成、用了什么参数）
 *   快照    ← dsh-drawai 的版本 / 回滚
 *   原子编辑 ← dsh-drawai 的双向人 AI 编辑（每一步可撤销）
 *   时间轴   ← dsh-drawai 的帧序列 / 动画闭环
 * 风格与 prompt 规约仍然由 domain 的 catalog + SKILL 资源包承担（handraw-style 的路线）。
 */
import { existsSync } from "node:fs";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  AssetStore,
  CapabilityRegistry,
  EditStack,
  compileTimeline,
  validateCanvas,
  validateOp,
  type AppliedOp,
  type CanvasDoc,
  type DeliveryInput,
  type DeliveryResult,
  type EditOp,
  type GalleryEntry,
  type GalleryFilter,
  type Issue,
  type ProviderCapability,
  type QiniuStorage,
  type Timeline,
  type TimelinePlan,
} from "@milktea/kernel";
import { LocalImageExecutor, deliver } from "@milktea/executor-local";

export class StudioError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "StudioError";
    this.code = code;
  }
}

export interface StudioOpenOptions {
  dir: string;
  providers?: ProviderCapability[];
  /** 配了就把所有图片/音视频产物同步一份到对象存储（七牛云） */
  storage?: QiniuStorage;
}

export interface SnapshotPayload {
  canvasId?: string;
  galleryIds?: string[];
  note?: string;
  tags?: string[];
}

export interface SnapshotDoc {
  version: 1;
  label: string;
  createdAt: string;
  canvasId?: string;
  galleryIds: string[];
  stacks: Record<string, ReturnType<EditStack["toJSON"]>>;
  note?: string;
}

interface StateDoc {
  version: 1;
  stacks: Record<string, ReturnType<EditStack["toJSON"]>>;
}

export class Studio {
  readonly dir: string;
  readonly store: AssetStore;
  readonly caps: CapabilityRegistry;
  #stacks = new Map<string, EditStack>();
  #image = new LocalImageExecutor();
  #statePath: string;

  private constructor(dir: string, opts: StudioOpenOptions) {
    this.dir = dir;
    this.store = new AssetStore(dir, { storage: opts.storage });
    this.caps = new CapabilityRegistry(opts.providers);
    this.#statePath = join(dir, "studio-state.json");
  }

  static async open(opts: StudioOpenOptions): Promise<Studio> {
    const studio = new Studio(opts.dir, opts);
    await mkdir(studio.dir, { recursive: true });
    await studio.store.load();
    if (existsSync(studio.#statePath)) {
      try {
        const state = JSON.parse(await readFile(studio.#statePath, "utf8")) as StateDoc;
        for (const [assetId, data] of Object.entries(state.stacks ?? {})) {
          studio.#stacks.set(assetId, EditStack.fromJSON(data));
        }
      } catch {
        // 状态文件坏了不该挡住画廊，重建即可
      }
    }
    return studio;
  }

  // ---------- 画廊 ----------

  gallery(filter: GalleryFilter = {}): Promise<GalleryEntry[]> {
    return this.store.list(filter);
  }

  async stats(): Promise<Awaited<ReturnType<AssetStore["stats"]>> & { providers: number }> {
    return { ...(await this.store.stats()), providers: this.caps.size };
  }

  addFile(file: string, opts: Parameters<AssetStore["put"]>[1] = {}): Promise<GalleryEntry> {
    if (!existsSync(file)) throw new StudioError("NO_ASSET", `文件不存在: ${file}`);
    return readFile(file).then((buffer) => this.store.put(buffer, opts));
  }

  // ---------- 原子编辑 ----------

  /**
   * 从根素材开始按顺序重放操作，得到当前结果。
   * 「重放」而不是「增量改」的原因：撤销、重做、换参数都能得到确定结果。
   */
  async applyOps(assetId: string, ops: EditOp[], note?: string): Promise<{ entry: GalleryEntry; applied: AppliedOp[]; stackSize: number }> {
    const issues = ops.flatMap((op, i) => validateOp(op, i));
    const error = issues.find((i) => i.level === "error");
    if (error) throw new StudioError("BAD_OP", `非法编辑操作: ${error.message}`);

    const stack = await this.#stackOf(assetId);
    for (const op of ops) stack.push(op, note);
    const entry = await this.#replay(assetId, stack.list(), note);
    await this.#saveState();
    return { entry, applied: stack.list(), stackSize: stack.size };
  }

  async undo(assetId: string): Promise<{ entry?: GalleryEntry; undone?: AppliedOp; canUndo: boolean }> {
    const stack = await this.#stackOf(assetId);
    const undone = stack.undo();
    if (!undone) return { canUndo: false };
    const remaining = stack.list();
    const entry = remaining.length ? await this.#replay(assetId, remaining) : undefined;
    await this.#saveState();
    return { entry, undone, canUndo: stack.canUndo };
  }

  async redo(assetId: string): Promise<{ entry: GalleryEntry; redone: AppliedOp; canRedo: boolean }> {
    const stack = await this.#stackOf(assetId);
    const redone = stack.redo();
    if (!redone) throw new StudioError("NO_REDO", "没有可重做的操作");
    const entry = await this.#replay(assetId, stack.list());
    await this.#saveState();
    return { entry, redone, canRedo: stack.canRedo };
  }

  async history(assetId: string): Promise<{ applied: AppliedOp[]; undone: AppliedOp[]; canUndo: boolean; canRedo: boolean }> {
    const stack = await this.#stackOf(assetId);
    const json = stack.toJSON();
    return { applied: json.applied, undone: json.undone, canUndo: stack.canUndo, canRedo: stack.canRedo };
  }

  // ---------- 分层交付 ----------

  /**
   * 交付：LayerDoc + 逐层 PNG → PSD / SVG / PNG / manifest / zip。
   * 只做落盘和账目；导出规则在 executor-local 的 deliver 里。
   */
  async deliver(input: DeliveryInput, opts: { note?: string; tags?: string[] } = {}): Promise<{ entry: GalleryEntry; result: DeliveryResult }> {
    const result = await deliver(input);
    const entry = await this.store.put(Buffer.from(result.zip), {
      kind: "deliverable",
      mime: "application/zip",
      media: "image",
      tags: ["deliverable", ...(opts.tags ?? [])],
      note: opts.note ?? `${result.manifest.package.baseName} · ${result.manifest.formats.join("/")}`,
      width: result.manifest.canvas.width,
      height: result.manifest.canvas.height,
      params: {
        sourceId: result.manifest.source.designId,
        version: result.manifest.package.version,
        formats: result.manifest.formats,
        layers: result.manifest.layers.length,
      },
    });
    return { entry, result };
  }

  /** 沿 parentId 找到根素材，再用操作栈重放 */
  async #replay(assetId: string, ops: AppliedOp[], note?: string): Promise<GalleryEntry> {
    const root = await this.#rootOf(assetId);
    if (root.media !== "image") throw new StudioError("BAD_MEDIA", `原子编辑目前只支持图片，收到 ${root.media}`);
    const source = join(this.store.dir, root.path);
    const result = await this.#image.execute({
      domain: "image",
      target: "local",
      positive: "",
      negative: "",
      params: { task: "ops", ops: ops.map((a) => a.op) },
      assets: { referenceImage: source },
      warnings: [],
      meta: {
        actionId: "A-007",
        styleIds: [],
        constraintIds: [],
        createdAt: new Date().toISOString(),
      },
    });
    const asset = result.assets[0];
    if (!asset?.b64) throw new StudioError("BAD_RESPONSE", "编辑执行器没有返回图片");
    const rawMeta = result.raw as Record<string, unknown> | undefined;
    return this.store.put(Buffer.from(asset.b64, "base64"), {
      mime: asset.mime ?? "image/png",
      media: "image",
      actionId: "A-007",
      provider: "local",
      parentId: root.id,
      tags: ["edit", `${ops.length}-ops`],
      note: note ?? `重放 ${ops.length} 步`,
      params: { ops: ops.map((a) => a.op.op) },
      ...(rawMeta?.width ? { width: rawMeta.width as number } : {}),
      ...(rawMeta?.height ? { height: rawMeta.height as number } : {}),
    });
  }

  async #rootOf(assetId: string): Promise<GalleryEntry> {
    let cursor = await this.store.find(assetId);
    if (!cursor) throw new StudioError("NO_ASSET", `画廊里没有 ${assetId}`);
    const seen = new Set<string>();
    while (cursor.parentId && !seen.has(cursor.id)) {
      seen.add(cursor.id);
      const parent = await this.store.find(cursor.parentId);
      if (!parent) break;
      cursor = parent;
    }
    return cursor;
  }

  /** 编辑栈按「根素材」记账：派生素材共享同一条历史，撤销才有整体语义 */
  async #stackOf(assetId: string): Promise<EditStack> {
    const root = await this.#rootOf(assetId);
    let stack = this.#stacks.get(root.id);
    if (!stack) {
      stack = new EditStack();
      this.#stacks.set(root.id, stack);
    }
    return stack;
  }

  async #saveState(): Promise<void> {
    const stacks: Record<string, ReturnType<EditStack["toJSON"]>> = {};
    for (const [id, stack] of this.#stacks) stacks[id] = stack.toJSON();
    const state: StateDoc = { version: 1, stacks };
    await writeFile(this.#statePath, JSON.stringify(state, null, 2), "utf8");
  }

  // ---------- 画布与快照 ----------

  async saveCanvas(doc: CanvasDoc, note?: string): Promise<{ entry: GalleryEntry; issues: Issue[] }> {
    const issues = validateCanvas(doc);
    const hasError = issues.some((i) => i.level === "error");
    if (hasError) throw new StudioError("BAD_CANVAS", `画布不合法: ${issues.find((i) => i.level === "error")?.message}`);
    const entry = await this.store.putText(JSON.stringify(doc, null, 2), {
      kind: "canvas",
      mime: "application/json",
      media: "image",
      tags: ["canvas"],
      note: note ?? doc.id,
    });
    return { entry, issues };
  }

  async loadCanvas(entryId: string): Promise<CanvasDoc> {
    const entry = await this.store.find(entryId);
    if (!entry) throw new StudioError("NO_ASSET", `画廊里没有 ${entryId}`);
    const raw = entry.text ?? (await this.store.get(entry)).toString("utf8");
    try {
      return JSON.parse(raw) as CanvasDoc;
    } catch {
      throw new StudioError("BAD_CANVAS", `画布 JSON 解析失败: ${entryId}`);
    }
  }

  /** 快照 = 画布指针 + 画廊指针 + 编辑栈，回滚时可整体还原 */
  async snapshot(label: string, payload: SnapshotPayload = {}): Promise<GalleryEntry> {
    const doc: SnapshotDoc = {
      version: 1,
      label,
      createdAt: new Date().toISOString(),
      galleryIds: payload.galleryIds ?? (await this.store.list({ limit: 50 })).map((e) => e.id),
      stacks: Object.fromEntries([...this.#stacks].map(([id, s]) => [id, s.toJSON()])),
      ...(payload.canvasId ? { canvasId: payload.canvasId } : {}),
      ...(payload.note ? { note: payload.note } : {}),
    };
    return this.store.putText(JSON.stringify(doc, null, 2), {
      kind: "snapshot",
      mime: "application/json",
      media: "image",
      tags: ["snapshot", ...(payload.tags ?? [])],
      note: label,
    });
  }

  async restore(snapshotId: string): Promise<{ snapshot: SnapshotDoc; canvas?: CanvasDoc; gallery: GalleryEntry[] }> {
    const entry = await this.store.find(snapshotId);
    if (!entry) throw new StudioError("NO_SNAPSHOT", `快照不存在: ${snapshotId}`);
    const raw = entry.text ?? (await this.store.get(entry)).toString("utf8");
    const snapshot = JSON.parse(raw) as SnapshotDoc;
    for (const [assetId, data] of Object.entries(snapshot.stacks ?? {})) {
      this.#stacks.set(assetId, EditStack.fromJSON(data));
    }
    await this.#saveState();
    const gallery = (
      await Promise.all(snapshot.galleryIds.map((id) => this.store.find(id)))
    ).filter((e): e is GalleryEntry => Boolean(e));
    const canvas = snapshot.canvasId ? await this.loadCanvas(snapshot.canvasId) : undefined;
    return { snapshot, gallery, ...(canvas ? { canvas } : {}) };
  }

  // ---------- 时间轴 ----------

  /** 编译帧计划，并把能力表校验一起做掉：目标不支持序列就不要发出去 */
  planSequence(timeline: Timeline): TimelinePlan & { capabilityIssues: Issue[]; targets: string[] } {
    const plan = compileTimeline(timeline);
    const capabilityIssues: Issue[] = [];
    for (const shot of timeline.shots) {
      if (!shot.target) continue;
      capabilityIssues.push(
        ...this.caps.assert({
          domain: shot.actionId.startsWith("VA") ? "video" : "image",
          target: shot.target,
          needsSequence: true,
        }),
      );
    }
    const targets = [...new Set(timeline.shots.map((s) => s.target).filter((t): t is string => Boolean(t)))];
    return {
      ...plan,
      ok: plan.ok && !capabilityIssues.some((i) => i.level === "error"),
      capabilityIssues,
      targets,
    };
  }

  /** 导出清单：给前端 / 审计 / 迁移用，一份 JSON 说明全部状态 */
  async manifest(): Promise<Record<string, unknown>> {
    const [stats, gallery, canvases, snapshots] = await Promise.all([
      this.stats(),
      this.gallery({ limit: 100 }),
      this.gallery({ kind: "canvas", limit: 20 }),
      this.gallery({ kind: "snapshot", limit: 20 }),
    ]);
    return {
      version: "0.4.0",
      generatedAt: new Date().toISOString(),
      studioDir: this.dir,
      stats,
      providers: this.caps.toJSON(),
      recentAssets: gallery,
      canvases: canvases.map((c) => ({ id: c.id, note: c.note, createdAt: c.createdAt })),
      snapshots: snapshots.map((s) => ({ id: s.id, note: s.note, createdAt: s.createdAt })),
    };
  }
}

export default Studio;
