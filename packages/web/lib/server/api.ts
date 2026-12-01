/**
 * MediaForge API 内核（Fetch API：Request → Response）。
 *
 * 全部接口就在这一个文件里，由 app/api/[...path]/route.ts 直接调用：
 * 页面、接口、执行器都跑在同一个 Next 进程里，没有独立后端进程。
 *
 * 端点支持 /api 前缀；SchemaConfig、资产仓、执行器都来自 workspace 包。
 */
import { existsSync, readFileSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { dirname, extname, join, resolve, sep } from "node:path";
import { createGateway } from "@mediaforge/gateway";
import type { Domain, Selection } from "@mediaforge/kernel";
import { CapabilityRegistry, buildExecutors, loadConfig, ExecutorRouter } from "@mediaforge/kernel";
import type { CanvasDoc, Timeline } from "@mediaforge/kernel";
import { LocalImageExecutor } from "@mediaforge/executor-local";
import { Studio } from "@mediaforge/studio";

/** 从当前目录向上找带 references/ 与 packages/ 的仓库根，避免依赖 import.meta 在打包后的形态 */
function findRepoRoot(start = process.cwd()): string {
  // turbopackIgnore：路径是运行时动态探测的，别让打包器把整个仓库当依赖追踪
  let dir = resolve(/* turbopackIgnore: true */ start);
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(dir, "references")) && existsSync(join(dir, "packages"))) return dir;
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return start;
}

const REPO_ROOT = findRepoRoot();
const REFS_DIR = join(REPO_ROOT, "references");
const STUDIO_DIR = process.env.MEDIAFORGE_STUDIO_DIR ?? join(REPO_ROOT, "studio");
const CONFIG_PATH = process.env.MEDIAFORGE_CONFIG ?? join(REPO_ROOT, "mediaforge.config.json");

const gw = createGateway();
const loaded = loadConfig(existsSync(/* turbopackIgnore: true */ CONFIG_PATH) ? CONFIG_PATH : undefined);
const built = buildExecutors(loaded.config);
const router = new ExecutorRouter(built.executors);
const capabilities = new CapabilityRegistry();
const localExecutor = new LocalImageExecutor();

let studioPromise: Promise<Studio> | undefined;
const studio = (): Promise<Studio> => (studioPromise ??= Studio.open({ dir: STUDIO_DIR }));

const REF_MIME: Record<string, string> = {
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
};

const TOOL_ACTION: Record<string, string> = {
  compress: "A-008",
  resize: "A-009",
  format: "A-010",
  ocr: "A-011",
  cutout: "A-004",
  upscale: "A-006",
};

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "content-type",
  "access-control-allow-methods": "GET,POST,OPTIONS",
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-cache", ...CORS },
  });
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const text = (await request.text()).trim();
  if (!text) return {};
  if (text.length > 4 * 1024 * 1024) throw new Error("请求体超过 4MB");
  return JSON.parse(text) as Record<string, unknown>;
}

async function sendAsset(id: string): Promise<Response> {
  const st = await studio();
  const entry = await st.store.find(id);
  if (!entry) return json(404, { error: `资产不存在: ${id}` });
  try {
    const buffer = await st.store.get(entry);
    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "content-type": entry.mime,
        "content-length": String(buffer.length),
        "cache-control": "public, max-age=31536000, immutable",
        ...CORS,
      },
    });
  } catch {
    return json(404, { error: `资产文件缺失: ${entry.path}` });
  }
}

async function sendRef(rel: string): Promise<Response> {
  const root = resolve(REFS_DIR);
  const target = resolve(root, rel);
  if (target !== root && !target.startsWith(root + sep)) return json(400, { error: "非法的参考图路径" });
  try {
    const buffer = await readFile(target);
    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "content-type": REF_MIME[extname(target).toLowerCase()] ?? "application/octet-stream",
        "content-length": String(buffer.length),
        "cache-control": "public, max-age=86400",
        ...CORS,
      },
    });
  } catch {
    return json(404, { error: `参考图不存在: ${rel}` });
  }
}

function toSelection(body: Record<string, unknown>): Selection {
  return {
    domain: body.domain as Domain | undefined,
    actionId: body.actionId as string | undefined,
    bundleId: body.bundleId as string | undefined,
    styleIds: (body.styleIds ?? body.styles) as string[] | undefined,
    specId: body.specId as string | undefined,
    paramId: body.paramId as string | undefined,
    constraintIds: (body.constraintIds ?? body.constraints) as string[] | undefined,
    customPrompt: (body.customPrompt ?? body.prompt) as string | undefined,
    referenceImage: (body.referenceImage ?? body.image) as string | undefined,
    firstFrame: body.firstFrame as string | undefined,
    lastFrame: body.lastFrame as string | undefined,
    referenceAudio: (body.referenceAudio ?? body.audio) as string | undefined,
    target: body.target as string | undefined,
    loose: Boolean(body.loose),
  };
}

function catalogOf(domain: Domain) {
  const entry = gw.entries.get(domain);
  if (!entry) return undefined;
  const c = entry.catalog;
  return {
    domain,
    actions: [...c.actions.values()].map((a) => ({ id: a.id, name: a.name, zh: a.zh, allows: a.allows, runtime: a.runtime })),
    styles: [...c.styles.values()].map((s) => ({ id: s.id, name: s.name, zh: s.zh, family: s.family, tags: s.tags })),
    specs: [...c.specs.values()],
    params: [...c.params.values()].map((p) => ({ id: p.id, name: p.name, zh: p.zh })),
    constraints: [...c.constraints.values()].map((x) => ({ id: x.id, name: x.name, zh: x.zh })),
    bundles: [...c.bundles.values()],
  };
}

/** 模板库：按分类分桶，用标题二元字重叠挑最贴近的案例缩略图；支持 q / category / limit / offset */
async function buildTemplates(url: URL): Promise<Response> {
  try {
    const dir = join(REFS_DIR, "templates");
    const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
    const categories: unknown[] = [];
    const items: unknown[] = [];
    type CaseThumb = { url: string; grams: Set<string>; seed: number };
    const caseBuckets: Record<string, CaseThumb[]> = {};
    const bigrams = (s: string): Set<string> => {
      const t = String(s || "").toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");
      const set = new Set<string>();
      for (let i = 0; i < t.length - 1; i++) set.add(t.slice(i, i + 2));
      return set;
    };
    try {
      const casesIdx = JSON.parse(await readFile(join(REFS_DIR, "cases", "index.json"), "utf8"));
      for (const c of casesIdx.items ?? []) {
        const bucket = (caseBuckets[c.category] ??= []);
        if (bucket.length < 80) bucket.push({ url: `/refs/${c.file}`, grams: bigrams(c.title), seed: bucket.length });
      }
    } catch {
      /* 图库缺失时模板照常返回 */
    }
    const pickThumbs = (category: string, text: string, seed: number): string[] => {
      const arr = caseBuckets[category] ?? [];
      if (!arr.length) return [];
      const want = bigrams(text);
      const scored = arr.map((c) => {
        let hit = 0;
        for (const g of want) if (c.grams.has(g)) hit++;
        return { url: c.url, score: hit };
      });
      scored.sort((a, b) => b.score - a.score || ((a.url.length + seed) % 97) - ((b.url.length + seed) % 97));
      const out: string[] = [];
      for (const s of scored) {
        if (out.length >= 2) break;
        if (!out.includes(s.url)) out.push(s.url);
      }
      return out;
    };
    for (const file of files) {
      const pack = JSON.parse(await readFile(join(dir, file), "utf8"));
      categories.push({
        id: pack.category,
        title: pack.title,
        prefix: pack.prefix,
        accent: pack.accent,
        note: pack.note,
        source: pack.source ?? [],
        count: pack.items.length,
      });
      for (const item of pack.items) {
        const seed = Number(item.code.replace(/\D/g, "")) || 0;
        items.push({ ...item, category: pack.category, thumbs: pickThumbs(pack.category, `${item.title} ${item.keywords?.join(" ") ?? ""}`, seed) });
      }
    }
    const order = ["photo", "handdrawn", "magazine", "knowledge", "figurine", "sticker", "illustration", "product", "comic"];
    (categories as Array<{ id: string }>).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    (items as Array<{ code: string; category: string }>).sort(
      (a, b) => order.indexOf(a.category) - order.indexOf(b.category) || a.code.localeCompare(b.code, "en"),
    );

    type TItem = { code: string; category: string; title?: string; desc?: string; template?: string; keywords?: string[] };
    const qs = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const category = url.searchParams.get("category") ?? "";
    const limit = Number(url.searchParams.get("limit") ?? 0);
    const offset = Math.max(0, Number(url.searchParams.get("offset") ?? 0));

    let list = items as TItem[];
    if (category && category !== "all") list = list.filter((x) => x.category === category);
    if (qs) {
      list = list.filter((x) =>
        `${x.code} ${x.title ?? ""} ${x.desc ?? ""} ${x.template ?? ""} ${(x.keywords ?? []).join(" ")}`.toLowerCase().includes(qs),
      );
    }
    const total = list.length;
    const page = limit > 0 ? list.slice(offset, offset + limit) : list;

    return json(200, {
      version: "0.5.0",
      note: "提示词模板改编自公开的 prompt 合集，品牌与工作室名已替换为风格描述；使用前请自行核对与调整。",
      categories,
      items: page,
      total,
      offset,
      limit: limit > 0 ? limit : total,
    });
  } catch {
    return json(404, { error: "模板库缺失：references/templates/*.json" });
  }
}

export async function handleApi(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const pathname = url.pathname.startsWith("/api/") ? url.pathname.slice(4) : url.pathname;
  const method = request.method.toUpperCase();

  if (method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

  try {
    if (method === "GET" && pathname === "/health") {
      return json(200, {
        ok: true,
        domains: gw.domains,
        stats: gw.stats(),
        executors: router.describe(gw.domains),
        configSource: loaded.source,
        configWarnings: [...loaded.warnings, ...built.errors],
        providers: capabilities.list().map((p) => ({ id: p.id, media: p.media, local: Boolean(p.local) })),
      });
    }

    if (method === "GET" && pathname === "/domains") return json(200, { domains: gw.domains });

    if (method === "GET" && pathname === "/catalog") {
      const domain = url.searchParams.get("domain") as Domain | null;
      if (domain) {
        const body = catalogOf(domain);
        return body ? json(200, body) : json(404, { error: `未知媒体域 ${domain}` });
      }
      return json(200, Object.fromEntries(gw.domains.map((d) => [d, catalogOf(d)])));
    }

    if (method === "GET" && pathname === "/search") {
      const q = url.searchParams.get("q") ?? "";
      return json(
        200,
        gw.search(q, { domain: (url.searchParams.get("domain") as Domain | null) ?? undefined, limit: Number(url.searchParams.get("limit") ?? 3) }),
      );
    }

    if (method === "POST" && pathname === "/compose") {
      const result = gw.compose(toSelection(await readJson(request)));
      return json(result.ok ? 200 : 422, result);
    }

    if (method === "POST" && (pathname === "/generate" || pathname === "/run")) {
      const result = await gw.run(toSelection(await readJson(request)), { executors: built.executors });
      const first = (result.execution as { assets?: { b64?: string; svg?: string; mime?: string; media?: "image" | "video" | "audio" }[] } | undefined)?.assets?.[0];
      // mock 执行器返回 SVG 源码，真实执行器返回 base64；两种都入库，前端才能预览
      const b64 = first?.b64 ?? (first?.svg ? Buffer.from(first.svg).toString("base64") : undefined);
      if (result.ok && b64) {
        const st = await studio();
        const entry = await st.store.put(Buffer.from(b64, "base64"), {
          mime: first?.mime ?? (first?.svg ? "image/svg+xml" : "application/octet-stream"),
          media: first?.media ?? "image",
          ...(result.payload?.meta.actionId ? { actionId: result.payload.meta.actionId } : {}),
          ...(result.executorId ? { provider: result.executorId } : {}),
          tags: ["run"],
        });
        return json(200, { ...result, galleryId: entry.id });
      }
      return json(result.ok ? 200 : 422, result);
    }

    if (method === "GET" && pathname === "/capabilities") return json(200, { providers: capabilities.toJSON() });

    if (method === "GET" && pathname === "/gallery") {
      const st = await studio();
      const id = url.searchParams.get("id");
      if (id) {
        const entry = await st.store.find(id);
        return entry ? json(200, { entry }) : json(404, { error: `资产不存在: ${id}` });
      }
      const entries = await st.gallery({
        ...(url.searchParams.get("kind") ? { kind: url.searchParams.get("kind") as "asset" | "canvas" | "snapshot" | "text" } : {}),
        ...(url.searchParams.get("media") ? { media: url.searchParams.get("media") as "image" | "video" | "audio" } : {}),
        ...(url.searchParams.get("actionId") ? { actionId: url.searchParams.get("actionId") as string } : {}),
        limit: Number(url.searchParams.get("limit") ?? 40),
      });
      return json(200, { count: entries.length, entries, stats: await st.stats() });
    }

    if (method === "POST" && pathname === "/gallery") {
      const body = await readJson(request);
      const st = await studio();
      const b64 = body.b64 as string | undefined;
      const file = body.path as string | undefined;
      const buffer = b64 ? Buffer.from(b64, "base64") : file ? readFileSync(/* turbopackIgnore: true */ file) : undefined;
      if (!buffer) return json(400, { error: "需要 b64 或 path 之一" });
      const entry = await st.store.put(buffer, {
        mime: (body.mime as string) ?? "image/png",
        media: (body.media as "image" | "video" | "audio") ?? "image",
        actionId: body.actionId as string | undefined,
        provider: body.provider as string | undefined,
        tags: (body.tags as string[]) ?? ["import"],
        note: body.note as string | undefined,
      });
      return json(200, { entry });
    }

    if (method === "POST" && pathname === "/tools") {
      const body = await readJson(request);
      const st = await studio();
      const assetId = body.assetId as string | undefined;
      const task = body.task as string | undefined;
      if (!assetId || !task) return json(400, { error: "assetId 与 task 必填" });
      const action = TOOL_ACTION[task];
      if (!action) return json(400, { error: `不支持的 task: ${task}（可用 ${Object.keys(TOOL_ACTION).join(", ")}）` });
      const entry = await st.store.find(assetId);
      if (!entry) return json(404, { error: `资产不存在: ${assetId}` });
      const params: Record<string, unknown> = { task };
      for (const key of ["quality", "format", "width", "height", "scale", "tolerance", "lang", "fit"]) {
        if (body[key] !== undefined) params[key] = body[key];
      }
      const result = await localExecutor.execute({
        domain: "image",
        target: "local",
        positive: "",
        negative: "",
        params,
        assets: { referenceImage: join(st.store.dir, entry.path) },
        warnings: [],
        meta: { actionId: action, styleIds: [], constraintIds: [], createdAt: new Date().toISOString() },
      });
      const asset = result.assets[0];
      const rawMeta = result.raw as Record<string, unknown> | undefined;
      const out = asset?.text
        ? await st.store.putText(asset.text, {
            kind: "text",
            mime: "text/plain",
            media: "image",
            actionId: action,
            provider: "local",
            parentId: entry.id,
            tags: [task],
            note: `${task} · ${asset.text.length} 字`,
          })
        : await st.store.put(Buffer.from(asset?.b64 ?? "", "base64"), {
            mime: asset?.mime ?? "image/png",
            media: entry.media,
            actionId: action,
            provider: "local",
            parentId: entry.id,
            tags: [task],
            params,
            ...(typeof rawMeta?.width === "number" ? { width: rawMeta.width } : {}),
            ...(typeof rawMeta?.height === "number" ? { height: rawMeta.height } : {}),
            note: task,
          });
      return json(200, { entry: out, raw: result.raw, latencyMs: result.latencyMs, bytesBefore: entry.bytes });
    }

    if (method === "POST" && pathname === "/ops") {
      const body = await readJson(request);
      const st = await studio();
      const assetId = body.assetId as string | undefined;
      if (!assetId) return json(400, { error: "assetId 必填" });
      if (body.undo) return json(200, await st.undo(assetId));
      if (body.redo) return json(200, await st.redo(assetId));
      const ops = body.ops as unknown[];
      if (!Array.isArray(ops) || !ops.length) return json(400, { error: "ops 必须是非空数组" });
      return json(200, await st.applyOps(assetId, ops as never, body.note as string | undefined));
    }

    if (method === "GET" && pathname === "/snapshots") {
      const st = await studio();
      return json(200, { snapshots: await st.gallery({ kind: "snapshot", limit: Number(url.searchParams.get("limit") ?? 20) }) });
    }

    if (method === "POST" && pathname === "/snapshots") {
      const body = await readJson(request);
      const st = await studio();
      const entry = await st.snapshot((body.label as string) ?? `snap-${Date.now()}`, {
        canvasId: body.canvasId as string | undefined,
        galleryIds: body.galleryIds as string[] | undefined,
        note: body.note as string | undefined,
      });
      return json(200, { entry });
    }

    if (method === "POST" && pathname === "/canvas") {
      const body = await readJson(request);
      const st = await studio();
      return json(200, await st.saveCanvas((body.canvas ?? body) as CanvasDoc, body.note as string | undefined));
    }

    if (method === "POST" && pathname === "/timeline") {
      const body = await readJson(request);
      const st = await studio();
      return json(200, st.planSequence((body.timeline ?? body) as Timeline));
    }

    if (method === "GET" && pathname === "/manifest") {
      const st = await studio();
      return json(200, await st.manifest());
    }

    if (method === "GET" && pathname === "/asset") return sendAsset(url.searchParams.get("id") ?? "");

    if (method === "GET" && pathname === "/cases") {
      try {
        const raw = await readFile(join(REFS_DIR, "cases", "index.json"), "utf8");
        const qs = (url.searchParams.get("q") ?? "").trim().toLowerCase();
        const category = url.searchParams.get("category") ?? "";
        const limit = Number(url.searchParams.get("limit") ?? 0);
        const offset = Math.max(0, Number(url.searchParams.get("offset") ?? 0));
        if (!qs && (!category || category === "all") && !(limit > 0)) {
          return new Response(raw, {
            status: 200,
            headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-cache", ...CORS },
          });
        }
        const idx = JSON.parse(raw) as { items?: Array<Record<string, unknown>>; [k: string]: unknown };
        type CItem = { id?: string; title?: string; prompt?: string; category?: string; source?: string; author?: string; file?: string };
        let items = (idx.items ?? []) as CItem[];
        if (category && category !== "all") items = items.filter((x) => x.category === category);
        if (qs) {
          items = items.filter((x) =>
            `${x.id ?? ""} ${x.title ?? ""} ${x.prompt ?? ""} ${x.category ?? ""} ${x.source ?? ""} ${x.author ?? ""}`.toLowerCase().includes(qs),
          );
        }
        const total = items.length;
        const page = limit > 0 ? items.slice(offset, offset + limit) : items;
        return json(200, { ...idx, items: page, count: total, total, offset, limit: limit > 0 ? limit : total });
      } catch {
        return json(404, { error: "案例图库缺失：references/cases/index.json" });
      }
    }

    if (method === "GET" && pathname === "/templates") return buildTemplates(url);

    if (method === "GET" && pathname === "/references") {
      try {
        const raw = await readFile(join(REFS_DIR, "manifest.json"), "utf8");
        return new Response(raw, {
          status: 200,
          headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-cache", ...CORS },
        });
      } catch {
        return json(404, { error: "参考图清单缺失：references/manifest.json" });
      }
    }

    if (method === "GET" && pathname.startsWith("/refs/")) {
      return sendRef(decodeURIComponent(pathname.slice("/refs/".length)));
    }

    if (method === "GET" && pathname === "/favicon.ico") return new Response(null, { status: 204 });

    return json(404, { error: `未知路由 ${method} ${pathname}` });
  } catch (e) {
    return json(500, { error: (e as Error).message });
  }
}
