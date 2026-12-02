/**
 * 形态 D：MCP stdio server（三域编排 + v0.4 工作室）。
 *
 * 零依赖最小实现：手写 JSON-RPC 帧，不引 SDK。支持
 *   initialize / ping / tools / resources / prompts / completion / logging
 *
 * 三条硬约束：
 *   1. stdout 只能输出 JSON-RPC 帧，日志一律 stderr；
 *   2. 请求按到达顺序串行处理，响应不乱序（客户端即使按行解析也不会错配）；
 *   3. run 的图片走 MCP image content / resource_link，不把 base64 塞进 text。
 */
import { createInterface } from "node:readline";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Domain, Selection } from "@milktea/gateway";
import { createGateway } from "@milktea/gateway";
import type { ExecutionResult, GeneratedAsset, GalleryEntry, Issue, Timeline } from "@milktea/kernel";
import { CapabilityRegistry, canvasToTimeline, loadStorage } from "@milktea/kernel";
import { Studio } from "@milktea/studio";

const SERVER_INFO = { name: "MilkTea", version: "0.4.0" };
/** 支持的协议版本，从新到旧；initialize 时按客户端请求协商 */
const SUPPORTED_PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];
/** 源码入口按文件位置推算；自包含 bundle 由启动器显式注入 MILKTEA_REPO_ROOT */
const REPO_ROOT = process.env.MILKTEA_REPO_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const STUDIO_DIR = process.env.MILKTEA_STUDIO_DIR ?? join(REPO_ROOT, "studio");

/**
 * MCP 客户端（豆包自定义连接器 / Codex / Claude Code）拉起子进程时的 cwd 不可控，
 * 相对路径会指到客户端自己的工作目录。这里统一把资产与配置按「先自身、再 cwd、最后仓库根」解析。
 */
const ASSET_KEYS = ["referenceImage", "firstFrame", "lastFrame", "referenceAudio"] as const;
const isRemoteAsset = (value: string): boolean => /^(https?:|data:|file:)/i.test(value);

function locatePath(value: string): string {
  if (!value || isRemoteAsset(value)) return value;
  const candidates: string[] = [];
  if (isAbsolute(value)) candidates.push(value);
  candidates.push(resolve(process.cwd(), value), resolve(REPO_ROOT, value));
  return candidates.find((p) => existsSync(p)) ?? value;
}

function normalizeSelection(args: Record<string, unknown>): Selection {
  const out: Record<string, unknown> = { ...args };
  for (const key of ASSET_KEYS) {
    const value = out[key];
    if (typeof value === "string" && value) out[key] = locatePath(value);
  }
  return out as unknown as Selection;
}

/** 配置查找顺序：显式参数 → 环境变量 → 仓库根 → cwd；找不到就让网关自己回退 mock */
function resolveConfigPath(value: unknown): string | undefined {
  if (typeof value === "string" && value) return locatePath(value);
  if (process.env.MILKTEA_CONFIG) return locatePath(process.env.MILKTEA_CONFIG);
  const repoConfig = resolve(REPO_ROOT, "milktea.config.json");
  if (existsSync(repoConfig)) return repoConfig;
  const cwdConfig = resolve(process.cwd(), "milktea.config.json");
  return existsSync(cwdConfig) ? cwdConfig : undefined;
}

const gw = createGateway();
const caps = new CapabilityRegistry();
let studioPromise: Promise<Studio> | undefined;
// MCP 侧产出的图也进七牛：QINIU_* 环境变量或 milktea.config.json 的 storage 段
const storageLoaded = loadStorage(resolveConfigPath(undefined));
const studio = (): Promise<Studio> =>
  (studioPromise ??= Studio.open({ dir: STUDIO_DIR, ...(storageLoaded.storage ? { storage: storageLoaded.storage } : {}) }));

const assetsNote = "图片用 referenceImage；视频用 firstFrame / lastFrame；音频用 referenceAudio";
/** 执行器可能挂起；超时只拦 run，不动其他本地工具，避免串行队列被单个调用堵死 */
const RUN_TIMEOUT_MS = 300_000;

// ---------------------------------------------------------------- 工具定义

const domainSchema = { type: "string", enum: ["image", "video", "audio"], description: "不填则按编号前缀自动识别" };

const SELECTION_PROPS = {
  domain: domainSchema,
  actionId: { type: "string", description: "动作编号：A- / VA- / AU-" },
  bundleId: { type: "string", description: "预设包编号：B- / VB- / AB-" },
  styleIds: { type: "array", items: { type: "string" }, description: "S- 风格 / VS- 视频风格 / AV- 音色" },
  specId: { type: "string", description: "SP- / VSP- / ASP-" },
  paramId: { type: "string", description: "P- / VP- / AP-" },
  constraintIds: { type: "array", items: { type: "string" }, description: "K- / VK- / AK-" },
  customPrompt: { type: "string", description: "用户补充描述，永远排在编号语义之后" },
  referenceImage: { type: "string" },
  firstFrame: { type: "string" },
  lastFrame: { type: "string" },
  referenceAudio: { type: "string" },
  target: { type: "string", description: "执行目标，如 dsh-images / sd / seedance / kling / tts / local" },
  loose: { type: "boolean" },
};

const TOOLS = [
  {
    name: "milktea_domains",
    description: "列出已加载的三个媒体域与编号统计。先看能力边界，再决定用哪个编号体系。",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "milktea_search",
    description: "自然语言检索候选编号组合（自动路由到图片 / 视频 / 音频域）。先把候选给用户确认。",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" }, domain: domainSchema, limit: { type: "number" } },
      required: ["query"],
    },
  },
  {
    name: "milktea_compose",
    description: `把编号组合编译成通过规则校验的模型请求体，只做编排不出图。${assetsNote}。`,
    inputSchema: { type: "object", properties: SELECTION_PROPS },
  },
  {
    name: "milktea_run",
    description: `编排并执行，返回 MCP 图片内容与画廊条目。执行器由配置决定；没有可用执行器会明确报 NO_EXECUTOR。${assetsNote}。`,
    inputSchema: {
      type: "object",
      properties: {
        ...SELECTION_PROPS,
        configPath: { type: "string", description: "配置文件路径，默认 ./milktea.config.json" },
        saveToGallery: { type: "boolean", description: "是否把产物写入工作室画廊，默认 true" },
        returnInlineImage: {
          type: "boolean",
          description: "是否把图片以 base64 内联返回，默认 true；产物较大或客户端只需链接时设为 false",
        },
        maxInlineBytes: {
          type: "number",
          description: "单张内联图片的字节上限，超限降级为 resource_link，默认 2097152（2 MB）",
        },
      },
    },
  },
  {
    name: "milktea_gallery",
    description: "工作室画廊：列出 / 查看已入库资产（sha 去重、派生链、带来源动作与参数）。素材重试、找历史产物时用。",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "get"], description: "默认 list" },
        id: { type: "string", description: "action=get 时必填" },
        kind: { type: "string", enum: ["asset", "canvas", "snapshot", "text"] },
        media: { type: "string", enum: ["image", "video", "audio"] },
        actionId: { type: "string" },
        parentId: { type: "string" },
        limit: { type: "number", description: "默认 20，最大 200" },
      },
    },
  },
  {
    name: "milktea_ops",
    description: "对画廊资产做原子编辑（缩放 / 裁切 / 调色 / 文字 / 擦除）与撤销重做。编辑可重放，不是就地改文件。",
    inputSchema: {
      type: "object",
      properties: {
        assetId: { type: "string", description: "目标资产 ID" },
        ops: {
          type: "array",
          description: "编辑操作数组，按顺序执行；与 undo / redo / history 互斥",
          items: {
            type: "object",
            required: ["op"],
            properties: {
              op: { type: "string", enum: ["crop", "resize", "grade", "text", "remove", "composite"] },
              x: { type: "number" },
              y: { type: "number" },
              width: { type: "number" },
              height: { type: "number" },
              brightness: { type: "number" },
              saturation: { type: "number" },
              gamma: { type: "number" },
              text: { type: "string", description: "text 操作要写的文字" },
              size: { type: "number" },
              color: { type: "string" },
              assetId: { type: "string", description: "composite 操作叠加的资产 ID" },
              opacity: { type: "number" },
            },
          },
        },
        note: { type: "string" },
        undo: { type: "boolean", description: "撤销最后一步" },
        redo: { type: "boolean", description: "重做一步" },
        history: { type: "boolean", description: "只看编辑栈，不改文件" },
      },
      required: ["assetId"],
    },
  },
  {
    name: "milktea_timeline",
    description: "把时间轴编译成帧计划，并校验每个镜头的执行目标是否支持序列。出视频前必须先过这一步。",
    inputSchema: {
      type: "object",
      properties: {
        timeline: {
          type: "object",
          required: ["id", "fps", "shots"],
          properties: {
            id: { type: "string" },
            fps: { type: "number", description: "默认 24" },
            durationSec: { type: "number", description: "不给就由镜头推导" },
            shots: {
              type: "array",
              items: {
                type: "object",
                required: ["id", "startSec", "durationSec", "actionId"],
                properties: {
                  id: { type: "string" },
                  startSec: { type: "number" },
                  durationSec: { type: "number" },
                  actionId: { type: "string", description: "如 VA-002" },
                  target: { type: "string" },
                  firstFrame: { type: "string" },
                  lastFrame: { type: "string" },
                  assetId: { type: "string" },
                  note: { type: "string" },
                },
              },
            },
            transitions: {
              type: "array",
              items: {
                type: "object",
                required: ["after", "type"],
                properties: {
                  after: { type: "string", description: "接在哪个镜头之后" },
                  type: { type: "string", enum: ["cut", "crossfade", "wipe"] },
                  durationSec: { type: "number" },
                },
              },
            },
          },
        },
        canvasId: { type: "string", description: "改传画廊里的画布 ID，自动转成时间轴" },
        fps: { type: "number", description: "配合 canvasId 使用，默认 24" },
      },
    },
  },
  {
    name: "milktea_snapshot",
    description: "会话快照：保存当前画布指针 + 画廊指针 + 编辑栈，或列出、还原某个快照。",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["save", "list", "restore"], description: "默认 list" },
        label: { type: "string", description: "action=save 时的标签" },
        id: { type: "string", description: "action=restore 时的快照 ID" },
        canvasId: { type: "string" },
        galleryIds: { type: "array", items: { type: "string" } },
        note: { type: "string" },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "milktea_capabilities",
    description: "能力表：11 个执行目标的媒体、蒙版、序列、画布、凭据要求。发请求前先确认目标能不能接。",
    inputSchema: {
      type: "object",
      properties: {
        domain: domainSchema,
        target: { type: "string", description: "填了就会返回该目标的能力校验结果" },
        needsMask: { type: "boolean" },
        needsSequence: { type: "boolean" },
        needsCanvas: { type: "boolean" },
      },
    },
  },
];

// ---------------------------------------------------------------- JSON-RPC 帧

type Content =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string }
  | { type: "resource_link"; uri: string; name: string; mimeType?: string; description?: string };

function send(id: unknown, result: unknown): void {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");
}

function sendError(id: unknown, code: number, message: string, data?: unknown): void {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message, ...(data ? { data } : {}) } }) + "\n");
}

const text = (body: unknown): Content => ({ type: "text", text: typeof body === "string" ? body : JSON.stringify(body, null, 2) });

/** 图片按 MCP image content 返回，绝不塞进 text */
function imageOf(asset: GeneratedAsset): Content | undefined {
  if (!asset.b64) return undefined;
  return { type: "image", data: asset.b64, mimeType: asset.mime ?? "image/png" };
}

/** 给模型看的摘要：去掉 base64，只留元信息 */
function stripAssets(execution: ExecutionResult | undefined): unknown[] {
  return (execution?.assets ?? []).map((a) => ({
    media: a.media,
    mime: a.mime,
    url: a.url,
    svg: a.svg ? `[svg ${a.svg.length} 字节]` : undefined,
    text: a.text ? (a.text.length > 2000 ? `${a.text.slice(0, 2000)}…（省略 ${a.text.length - 2000} 字）` : a.text) : undefined,
    inlineImage: Boolean(a.b64),
  }));
}

// ---------------------------------------------------------------- 工作室

const galleryUri = (id: string): string => `milktea://gallery/${id}`;

/** 协议级错误：带上 JSON-RPC error code，避免和工具级失败混在一起 */
class McpError extends Error {
  code: number;
  constructor(code: number, message: string) {
    super(message);
    this.name = "McpError";
    this.code = code;
  }
}

function galleryIdOf(uri: string): string | undefined {
  const prefix = "milktea://gallery/";
  return uri.startsWith(prefix) ? uri.slice(prefix.length) : undefined;
}

function resourceOf(entry: GalleryEntry): { uri: string; name: string; description?: string; mimeType: string } {
  const title = entry.note ?? `${entry.kind} ${entry.id}`;
  return {
    uri: galleryUri(entry.id),
    name: `${entry.id} · ${title}`,
    mimeType: entry.mime,
    description: [entry.actionId, entry.provider, entry.tags?.join("/"), `${entry.bytes}B`].filter(Boolean).join(" | "),
  };
}

/** 产物落库：图 / 文本 / svg 三类都能进画廊，失败只降级告警，不影响本次结果 */
async function persistAsset(asset: GeneratedAsset, meta: { actionId?: string; provider?: string }): Promise<GalleryEntry | undefined> {
  const st = await studio();
  const base = {
    media: asset.media,
    mime: asset.mime ?? "image/png",
    ...(meta.actionId ? { actionId: meta.actionId } : {}),
    ...(meta.provider ? { provider: meta.provider } : {}),
    tags: ["mcp"],
  };
  if (asset.b64) return st.store.put(Buffer.from(asset.b64, "base64"), base);
  if (asset.svg) return st.store.putText(asset.svg, { ...base, mime: "image/svg+xml", kind: "asset" });
  if (asset.text) return st.store.putText(asset.text, { ...base, mime: "text/plain", kind: "text" });
  return undefined;
}

// ---------------------------------------------------------------- 工具实现

async function callRun(args: Record<string, unknown>): Promise<{ content: Content[]; isError?: boolean }> {
  const domain = args.domain as Domain | undefined;
  const configPath = resolveConfigPath(args.configPath);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let result: Awaited<ReturnType<typeof gw.run>>;
  try {
    result = await Promise.race([
      gw.run(normalizeSelection(args), {
        ...(domain ? { domain } : {}),
        ...(configPath ? { configPath } : {}),
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`执行超时（${RUN_TIMEOUT_MS / 1000}s），请检查执行器是否可用`)), RUN_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (!result.ok) {
    return { content: [text({ ok: false, stage: result.stage, error: result.error, compose: result.compose })], isError: true };
  }

  const execution = result.execution as ExecutionResult | undefined;
  const actionId = result.payload?.meta.actionId;
  const content: Content[] = [];
  const saved: GalleryEntry[] = [];
  const warnings: string[] = [];

  if (args.saveToGallery !== false) {
    for (const asset of execution?.assets ?? []) {
      try {
        const entry = await persistAsset(asset, { actionId, provider: result.executorId });
        if (entry) saved.push(entry);
      } catch (e) {
        warnings.push(`画廊入库失败: ${(e as Error).message}`);
      }
    }
  }

  const maxInlineBytes = Math.max(0, Number(args.maxInlineBytes ?? 2_097_152));
  const inlineImages: Content[] = [];
  let inlineSkipped = 0;
  if (args.returnInlineImage !== false) {
    for (const asset of (execution?.assets ?? []).slice(0, 4)) {
      const image = imageOf(asset);
      if (!image) continue;
      if (Buffer.byteLength(image.data, "base64") > maxInlineBytes) {
        inlineSkipped++;
        continue;
      }
      inlineImages.push(image);
    }
  }
  if (inlineSkipped) warnings.push(`${inlineSkipped} 张图超过内联上限 ${maxInlineBytes}B，已降级为链接`);

  content.push(
    text({
      ok: true,
      domain: result.domain,
      executor: result.executorId,
      latencyMs: execution?.latencyMs,
      assets: stripAssets(execution),
      gallery: saved.map((e) => ({ id: e.id, uri: galleryUri(e.id), kind: e.kind, mime: e.mime, bytes: e.bytes })),
      payload: result.payload,
      warnings: [...result.warnings, ...warnings],
    }),
  );

  content.push(...inlineImages);
  for (const entry of saved.slice(0, 4)) content.push({ type: "resource_link", ...resourceOf(entry) });

  return { content };
}

async function callGallery(args: Record<string, unknown>): Promise<unknown> {
  const st = await studio();
  const action = String(args.action ?? "list");
  if (action === "get") {
    const id = String(args.id ?? "");
    if (!id) throw new Error("action=get 需要 id");
    const entry = await st.store.find(id);
    if (!entry) throw new Error(`画廊里没有 ${id}`);
    return { entry: { ...entry, text: entry.text && entry.text.length > 4000 ? `${entry.text.slice(0, 4000)}…` : entry.text } };
  }
  const limit = Math.min(Math.max(Number(args.limit ?? 20), 1), 200);
  const entries = await st.gallery({
    ...(args.kind ? { kind: args.kind as GalleryEntry["kind"] } : {}),
    ...(args.media ? { media: args.media as GalleryEntry["media"] } : {}),
    ...(args.actionId ? { actionId: String(args.actionId) } : {}),
    limit,
  });
  return {
    count: entries.length,
    stats: await st.stats(),
    entries: entries.map((e) => ({ ...e, text: e.text ? `${e.text.slice(0, 120)}${e.text.length > 120 ? "…" : ""}` : undefined })),
  };
}

async function callOps(args: Record<string, unknown>): Promise<unknown> {
  const st = await studio();
  const assetId = String(args.assetId ?? "");
  if (!assetId) throw new Error("assetId 必填");
  if (args.undo) return st.undo(assetId);
  if (args.redo) return st.redo(assetId);
  if (args.history) return st.history(assetId);
  const ops = args.ops;
  if (!Array.isArray(ops) || ops.length === 0) throw new Error("需要非空 ops 数组，或 undo / redo / history 之一");
  const out = await st.applyOps(assetId, ops as never, args.note ? String(args.note) : undefined);
  return { ...out, uri: galleryUri(out.entry.id) };
}

async function callTimeline(args: Record<string, unknown>): Promise<unknown> {
  const st = await studio();
  let timeline = args.timeline as Timeline | undefined;
  if (!timeline && args.canvasId) {
    const doc = await st.loadCanvas(String(args.canvasId));
    timeline = canvasToTimeline(doc, args.fps ? { fps: Number(args.fps) } : {});
  }
  if (!timeline) throw new Error("需要 timeline 或 canvasId 之一");
  return st.planSequence(timeline);
}

async function callSnapshot(args: Record<string, unknown>): Promise<unknown> {
  const st = await studio();
  const action = String(args.action ?? "list");
  if (action === "save") {
    const entry = await st.snapshot(String(args.label ?? `snap-${Date.now()}`), {
      ...(args.canvasId ? { canvasId: String(args.canvasId) } : {}),
      ...(args.galleryIds ? { galleryIds: args.galleryIds as string[] } : {}),
      ...(args.note ? { note: String(args.note) } : {}),
    });
    return { entry, uri: galleryUri(entry.id) };
  }
  if (action === "restore") {
    const id = String(args.id ?? "");
    if (!id) throw new Error("action=restore 需要 id");
    return st.restore(id);
  }
  return { snapshots: await st.gallery({ kind: "snapshot", limit: Math.min(Number(args.limit ?? 20), 200) }) };
}

function callCapabilities(args: Record<string, unknown>): unknown {
  const target = args.target ? String(args.target) : undefined;
  if (!target) return { count: caps.size, providers: caps.list() };
  const domain = (args.domain as Domain | undefined) ?? "image";
  const issues: Issue[] = caps.assert({
    domain,
    target,
    ...(args.needsMask ? { needsMask: true } : {}),
    ...(args.needsSequence ? { needsSequence: true } : {}),
    ...(args.needsCanvas ? { needsCanvas: true } : {}),
  });
  return { ok: issues.length === 0, target, domain, provider: caps.find(target), issues };
}

// ---------------------------------------------------------------- 资源

async function listResources(): Promise<unknown> {
  try {
    const st = await studio();
    const entries = await st.gallery({ limit: 50 });
    return { resources: entries.map(resourceOf), resourceTemplates: [] };
  } catch {
    // 画廊还没建起来时不该让资源列表整体失败
    return { resources: [], resourceTemplates: [] };
  }
}

async function readResource(uri: string): Promise<unknown> {
  const id = galleryIdOf(uri);
  if (!id) throw new McpError(-32002, `不认识的资源 URI: ${uri}（目前只支持 milktea://gallery/<id>`);
  const st = await studio();
  const entry = await st.store.find(id);
  if (!entry) throw new McpError(-32002, `资源不存在: ${id}`);
  if (entry.text) return { contents: [{ uri, mimeType: entry.mime, text: entry.text }] };
  const buffer = await readFile(join(st.store.dir, entry.path));
  return { contents: [{ uri, mimeType: entry.mime, blob: buffer.toString("base64") }] };
}

// ---------------------------------------------------------------- 分发

async function handle(msg: Record<string, unknown>): Promise<void> {
  const { id, method, params } = msg as { id: unknown; method?: string; params?: Record<string, unknown> };
  const isNotification = id === undefined || id === null;

  switch (method) {
    case "initialize": {
      const requested = String(params?.protocolVersion ?? "");
      const protocolVersion = SUPPORTED_PROTOCOLS.includes(requested) ? requested : SUPPORTED_PROTOCOLS[0];
      send(id, {
        protocolVersion,
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
        },
        serverInfo: SERVER_INFO,
        instructions:
          "MilkTea 工具链：milktea_domains 看能力边界 → milktea_search 找编号 → milktea_compose 出请求体 → milktea_run 执行。执行后用 milktea_gallery 查历史产物、milktea_ops 做原子编辑、milktea_snapshot 保存/还原会话、milktea_timeline 编排视频帧计划、milktea_capabilities 确认执行目标能力。图片用 referenceImage 传本地路径或 URL。",
      });
      return;
    }

    case "ping":
      send(id, {});
      return;

    case "tools/list":
      send(id, { tools: TOOLS });
      return;

    case "resources/list":
      send(id, await listResources());
      return;

    case "resources/templates/list":
      send(id, { resourceTemplates: [] });
      return;

    case "resources/read":
      try {
        send(id, await readResource(String(params?.uri ?? "")));
      } catch (e) {
        const err = e as McpError;
        sendError(id, err.code ?? -32603, err.message);
      }
      return;

    case "prompts/list":
      send(id, { prompts: [] });
      return;

    case "completion/complete":
      send(id, { completion: { values: [], total: 0, hasMore: false } });
      return;

    case "logging/setLevel":
      send(id, {});
      return;

    case "notifications/initialized":
    case "notifications/cancelled":
      return;

    case "tools/call": {
      const name = String(params?.name ?? "");
      const args = (params?.arguments ?? {}) as Record<string, unknown>;
      const domain = args.domain as Domain | undefined;
      try {
        if (name === "milktea_domains") {
          send(id, { content: [text({ domains: gw.domains, stats: gw.stats(), studioDir: STUDIO_DIR, studioReady: Boolean(studioPromise) })] });
          return;
        }
        if (name === "milktea_search") {
          const query = String(args.query ?? "").trim();
          if (!query) throw new Error("query 不能为空，请给出要找的内容");
          const hits = gw.search(query, {
            ...(domain ? { domain } : {}),
            limit: Number(args.limit ?? 3),
          });
          send(id, { content: [text(hits)] });
          return;
        }
        if (name === "milktea_compose") {
          const result = gw.compose(normalizeSelection(args), domain ? { domain } : {});
          send(id, { content: [text(result)], isError: !result.ok });
          return;
        }
        if (name === "milktea_run") {
          const out = await callRun(args);
          send(id, out);
          return;
        }
        if (name === "milktea_gallery") {
          send(id, { content: [text(await callGallery(args))] });
          return;
        }
        if (name === "milktea_ops") {
          send(id, { content: [text(await callOps(args))] });
          return;
        }
        if (name === "milktea_timeline") {
          send(id, { content: [text(await callTimeline(args))] });
          return;
        }
        if (name === "milktea_snapshot") {
          send(id, { content: [text(await callSnapshot(args))] });
          return;
        }
        if (name === "milktea_capabilities") {
          send(id, { content: [text(callCapabilities(args))] });
          return;
        }
        sendError(id, -32602, `未知工具 ${name}`);
      } catch (e) {
        // 工具级失败用 isError，协议级才用 JSON-RPC error
        send(id, { content: [text({ ok: false, error: (e as Error).message })], isError: true });
      }
      return;
    }

    default:
      if (!isNotification) sendError(id, -32601, `不支持的方法 ${method}`);
  }
}

/** 串行队列：请求按到达顺序处理，响应不会乱序 */
let chain: Promise<void> = Promise.resolve();

function enqueue(line: string): void {
  chain = chain.then(async () => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg: unknown;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      sendError(null, -32700, "JSON 解析失败");
      return;
    }
    if (Array.isArray(msg)) {
      sendError(null, -32600, "不支持 JSON-RPC 批量请求（MCP 2025-06-18 已移除）");
      return;
    }
    try {
      await handle(msg as Record<string, unknown>);
    } catch (e) {
      sendError((msg as { id?: unknown }).id ?? null, -32603, `内部错误: ${(e as Error).message}`);
    }
  });
}

const rl = createInterface({ input: process.stdin });
rl.on("line", enqueue);

const stats = gw.stats();
console.error(
  `MilkTea mcp ready — image ${stats.image.actions} / video ${stats.video.actions} / audio ${stats.audio.actions} actions · studio ${existsSync(STUDIO_DIR) ? STUDIO_DIR : `${STUDIO_DIR}(待建)`}`,
);
