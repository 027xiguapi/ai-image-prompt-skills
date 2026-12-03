/**
 * 资产仓：把 run 出来的二进制 / 文本落盘，并维护 gallery 索引。
 *
 * 借鉴 dsh-images 的画廊：产物不是散落文件，而是可检索的条目（sha256 去重、带来源动作与参数）。
 * 内核仍然零外部依赖，只用 node 内置模块。
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, rm, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import type { MediaType } from "./executors/types.ts";
import { extensionOf, isRemoteMedia, QiniuStorage } from "./storage.ts";

export type AssetKind = "asset" | "canvas" | "snapshot" | "text" | "design" | "deliverable";

/** 对象存储上的副本：本地始终留一份，CDN 侧是镜像 */
export interface OssRecord {
  provider: string;
  key: string;
  url: string;
  status: "ok" | "failed";
  uploadedAt: string;
  error?: string;
}

export interface GalleryEntry {
  id: string;
  kind: AssetKind;
  media: MediaType;
  mime: string;
  sha256: string;
  /** 相对 storeDir 的路径 */
  path: string;
  bytes: number;
  createdAt: string;
  actionId?: string;
  provider?: string;
  params?: Record<string, unknown>;
  parentId?: string;
  tags?: string[];
  width?: number;
  height?: number;
  durationSec?: number;
  /** 纯文本产物（OCR / 脚本）直接内联存一份，便于检索 */
  text?: string;
  note?: string;
  /** 对象存储（七牛）副本；配置了存储后，图片/视频/音频条目都会带 */
  oss?: OssRecord;
  /** 同名 sha 条目被重复提交时的引用计数，不落盘 */
  refs?: number;
}

export interface GalleryDoc {
  version: 1;
  updatedAt: string;
  entries: GalleryEntry[];
}

export interface PutOptions {
  media?: MediaType;
  mime?: string;
  kind?: AssetKind;
  actionId?: string;
  provider?: string;
  params?: Record<string, unknown>;
  parentId?: string;
  tags?: string[];
  width?: number;
  height?: number;
  durationSec?: number;
  note?: string;
}

export interface GalleryFilter {
  media?: MediaType;
  kind?: AssetKind;
  actionId?: string;
  tag?: string;
  parentId?: string;
  limit?: number;
}

const EXT_BY_MIME: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "text/plain": "txt",
  "application/json": "json",
  "application/zip": "zip",
};

function extOf(mime: string): string {
  return EXT_BY_MIME[mime] ?? "bin";
}

function mediaOfMime(mime: string, fallback: MediaType): MediaType {
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("image/")) return "image";
  return fallback;
}

function nowIso(): string {
  return new Date().toISOString();
}

function shortId(sha: string, salt = ""): string {
  return createHash("sha1").update(sha + salt).digest("hex").slice(0, 12);
}

export interface AssetStoreOptions {
  /** 配置了就把二进制产物同步到对象存储；没配就完全保持本地行为 */
  storage?: QiniuStorage;
}

export class AssetStore {
  readonly dir: string;
  readonly #storage?: QiniuStorage;
  #doc: GalleryDoc = { version: 1, updatedAt: nowIso(), entries: [] };
  #loaded = false;

  constructor(dir: string, opts: AssetStoreOptions = {}) {
    this.dir = dir;
    this.#storage = opts.storage;
  }

  /** 存储后端（可能为 undefined：表示纯本地模式） */
  get storage(): QiniuStorage | undefined {
    return this.#storage;
  }

  get indexPath(): string {
    return join(this.dir, "gallery.json");
  }

  async load(): Promise<GalleryDoc> {
    if (this.#loaded) return this.#doc;
    mkdir(this.dir, { recursive: true });
    if (existsSync(this.indexPath)) {
      const raw = await readFile(this.indexPath, "utf8");
      try {
        const parsed = JSON.parse(raw) as GalleryDoc;
        if (parsed && Array.isArray(parsed.entries)) this.#doc = { version: 1, updatedAt: parsed.updatedAt, entries: parsed.entries };
      } catch {
        throw new Error(`gallery.json 损坏，无法解析: ${this.indexPath}`);
      }
    }
    this.#loaded = true;
    return this.#doc;
  }

  async list(filter: GalleryFilter = {}): Promise<GalleryEntry[]> {
    const doc = await this.load();
    let items = doc.entries;
    if (filter.media) items = items.filter((e) => e.media === filter.media);
    if (filter.kind) items = items.filter((e) => e.kind === filter.kind);
    if (filter.actionId) items = items.filter((e) => e.actionId === filter.actionId);
    if (filter.parentId) items = items.filter((e) => e.parentId === filter.parentId);
    const tag = filter.tag;
    if (tag) items = items.filter((e) => (e.tags ?? []).includes(tag));
    items = [...items].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    return typeof filter.limit === "number" ? items.slice(0, filter.limit) : items;
  }

  async find(id: string): Promise<GalleryEntry | undefined> {
    const doc = await this.load();
    return doc.entries.find((e) => e.id === id || e.sha256 === id);
  }

  async put(buffer: Buffer, opts: PutOptions = {}): Promise<GalleryEntry> {
    const doc = await this.load();
    const mime = opts.mime ?? "application/octet-stream";
    const sha = createHash("sha256").update(buffer).digest("hex");
    const existing = doc.entries.find((e) => e.sha256 === sha);
    if (existing) {
      // 同一份字节再次落盘：不重复写文件，只累计引用并补标签
      existing.refs = (existing.refs ?? 1) + 1;
      if (opts.tags?.length) existing.tags = [...new Set([...(existing.tags ?? []), ...opts.tags])];
      if (opts.actionId && !existing.actionId) existing.actionId = opts.actionId;
      // 之前没配存储、或上传失败过的条目，这里顺手补一份到 OSS
      await this.#syncRemote(existing, buffer);
      await this.#save();
      return existing;
    }

    const media = opts.media ?? mediaOfMime(mime, "image");
    const rel = join(/* turbopackIgnore: true */ sha.slice(0, 2), sha.slice(2, 4), `${sha.slice(0, 16)}.${extOf(mime)}`);
    const absolute = join(/* turbopackIgnore: true */ this.dir, rel);
    await mkdir(dirname(absolute), { recursive: true });
    await writeFile(absolute, buffer);

    const entry: GalleryEntry = {
      id: shortId(sha, String(doc.entries.length)),
      kind: opts.kind ?? "asset",
      media,
      mime,
      sha256: sha,
      path: rel,
      bytes: buffer.length,
      createdAt: nowIso(),
      refs: 1,
      ...(opts.actionId ? { actionId: opts.actionId } : {}),
      ...(opts.provider ? { provider: opts.provider } : {}),
      ...(opts.params ? { params: opts.params } : {}),
      ...(opts.parentId ? { parentId: opts.parentId } : {}),
      ...(opts.tags?.length ? { tags: opts.tags } : {}),
      ...(opts.width ? { width: opts.width } : {}),
      ...(opts.height ? { height: opts.height } : {}),
      ...(opts.durationSec ? { durationSec: opts.durationSec } : {}),
      ...(opts.note ? { note: opts.note } : {}),
    };
    // 生成 / 编辑 / 导出 / 上传进来的图片与音视频，落盘之后立刻同步一份到对象存储
    await this.#syncRemote(entry, buffer);
    doc.entries.push(entry);
    await this.#save();
    return entry;
  }

  async putText(text: string, opts: PutOptions = {}): Promise<GalleryEntry> {
    const entry = await this.put(Buffer.from(text, "utf8"), {
      kind: opts.kind ?? "text",
      mime: opts.mime ?? "text/plain",
      media: opts.media ?? "image",
      ...opts,
    });
    if (!entry.text) {
      entry.text = text;
      await this.#save();
    }
    return entry;
  }

  /** 读回二进制；entry 可以是条目或 id */
  async get(target: string | GalleryEntry): Promise<Buffer> {
    const entry = typeof target === "string" ? await this.find(target) : target;
    if (!entry) throw new Error(`资产不存在: ${String(target)}`);
    return readFile(join(this.dir, entry.path));
  }

  async remove(id: string): Promise<boolean> {
    const doc = await this.load();
    const idx = doc.entries.findIndex((e) => e.id === id);
    if (idx < 0) return false;
    const [entry] = doc.entries.splice(idx, 1);
    const stillUsed = doc.entries.some((e) => e.sha256 === entry.sha256);
    if (!stillUsed) await rm(join(this.dir, entry.path), { force: true });
    await this.#save();
    return true;
  }

  /** 索引里有、磁盘上没了的条目（拷贝仓库时会遇到） */
  async pruneMissing(): Promise<string[]> {
    const doc = await this.load();
    const gone: string[] = [];
    for (const entry of [...doc.entries]) {
      const abs = join(this.dir, entry.path);
      const ok = existsSync(abs) && (await stat(abs)).isFile();
      if (!ok) {
        gone.push(entry.id);
        doc.entries = doc.entries.filter((e) => e.id !== entry.id);
      }
    }
    if (gone.length) await this.#save();
    return gone;
  }

  async stats(): Promise<{ total: number; bytes: number; byMedia: Record<string, number>; byKind: Record<string, number> }> {
    const doc = await this.load();
    const byMedia: Record<string, number> = {};
    const byKind: Record<string, number> = {};
    let bytes = 0;
    for (const e of doc.entries) {
      bytes += e.bytes;
      byMedia[e.media] = (byMedia[e.media] ?? 0) + 1;
      byKind[e.kind] = (byKind[e.kind] ?? 0) + 1;
    }
    return { total: doc.entries.length, bytes, byMedia, byKind };
  }

  /**
   * 把已落盘的存量资产补传到对象存储（配置七牛之前产生的图片也能追平）。
   * limit 控制一次最多处理多少条，避免大仓库一口气打满带宽。
   */
  async syncRemote(
    limit = 20,
  ): Promise<{ total: number; uploaded: number; failed: number; skipped: number; errors: { id: string; message: string }[] }> {
    const doc = await this.load();
    const pending = doc.entries.filter((e) => isRemoteMedia(e.mime, e.media) && e.oss?.status !== "ok");
    const batch = [...pending].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, Math.max(0, limit));
    const errors: { id: string; message: string }[] = [];
    let uploaded = 0;
    let failed = 0;
    let skipped = 0;
    for (const entry of batch) {
      let buffer: Buffer;
      try {
        buffer = await readFile(join(this.dir, entry.path));
      } catch {
        skipped += 1;
        continue;
      }
      await this.#syncRemote(entry, buffer);
      if (entry.oss?.status === "ok") uploaded += 1;
      else {
        failed += 1;
        errors.push({ id: entry.id, message: entry.oss?.error ?? "上传失败" });
      }
    }
    if (uploaded || failed) await this.#save();
    return { total: pending.length, uploaded, failed, skipped, errors: errors.slice(0, 10) };
  }

  /** 上传单条到对象存储；失败只记录，不影响本地可用性 */
  async #syncRemote(entry: GalleryEntry, buffer: Buffer): Promise<void> {
    const storage = this.#storage;
    if (!storage || !isRemoteMedia(entry.mime, entry.media) || entry.oss?.status === "ok") return;
    const key = storage.keyFor(entry.sha256, entry.mime, entry.media, new Date(entry.createdAt));
    try {
      const res = await storage.upload(buffer, { key, mime: entry.mime });
      entry.oss = { provider: res.provider, key: res.key, url: res.url, status: "ok", uploadedAt: nowIso() };
    } catch (e) {
      entry.oss = {
        provider: storage.provider,
        key,
        url: "",
        status: "failed",
        uploadedAt: nowIso(),
        error: (e as Error).message.slice(0, 300),
      };
    }
  }

  async #save(): Promise<void> {
    this.#doc.updatedAt = nowIso();
    mkdir(this.dir, { recursive: true }).catch(() => undefined);
    await writeFile(this.indexPath, JSON.stringify(this.#doc, null, 2), "utf8");
  }
}

/** 从任意路径读一个文件并塞进仓储，便于把本地老素材纳入画廊 */
export async function ingestFile(store: AssetStore, file: string, opts: PutOptions = {}): Promise<GalleryEntry> {
  const buffer = await readFile(file);
  return store.put(buffer, { mime: opts.mime ?? mimeByExt(extname(file)), ...opts });
}

function mimeByExt(ext: string): string {
  const e = ext.toLowerCase().replace(/^\./, "");
  const hit = Object.entries(EXT_BY_MIME).find(([, v]) => v === e);
  return hit ? hit[0] : "application/octet-stream";
}
