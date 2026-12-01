/**
 * 本地 HTTP API（零依赖，node:http）。
 *
 * 端点：
 *   GET  /health              健康检查 + 三域统计 + 执行器清单 + 能力表
 *   GET  /domains             三个媒体域
 *   GET  /catalog?domain=     编号摘要（前端做下拉时用），不传 domain 返回三域
 *   GET  /search?q=&domain=   检索候选
 *   POST /compose             只编排
 *   POST /generate            编排 + 执行（兼容旧路径 /run）
 *   GET  /capabilities        执行目标能力表
 *   GET  /gallery             Studio 画廊（?kind=&media=&limit=）
 *   POST /gallery             把请求体里的 base64 / 路径素材入库
 *   POST /ops                 原子编辑（?undo / ?redo 走历史）
 *   GET  /snapshots           快照列表
 *   POST /snapshots           打快照
 *   POST /canvas              保存画布文档
 *   POST /timeline            编译时间轴帧计划并做能力校验
 *   GET  /manifest            Studio 全量清单
 *
 * 默认端口 8787，环境变量 PORT / MEDIAFORGE_CONFIG / MEDIAFORGE_STUDIO_DIR 可覆盖。
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { Domain, Selection } from "@mediaforge/gateway";
import { createGateway } from "@mediaforge/gateway";
import type { CanvasDoc, Timeline } from "@mediaforge/kernel";
import { CapabilityRegistry, buildExecutors, loadConfig, ExecutorRouter } from "@mediaforge/kernel";
import { LocalImageExecutor } from "@mediaforge/executor-local";
import { Studio } from "@mediaforge/studio";

const PORT = Number(process.env.PORT ?? 8787);
const gw = createGateway();

const broken = [...gw.entries.entries()].filter(([, entry]) => entry.catalog.loadErrors.length > 0);
if (broken.length > 0) {
  console.error("catalog 校验失败，服务不启动：");
  for (const [domain, entry] of broken) for (const err of entry.catalog.loadErrors) console.error(` - [${domain}] ${err}`);
  process.exit(1);
}

const loaded = loadConfig();
const built = buildExecutors(loaded.config);
for (const err of built.errors) console.error("执行器配置错误:", err);
const router = new ExecutorRouter(built.executors);

const STUDIO_DIR = process.env.MEDIAFORGE_STUDIO_DIR ?? "studio";
const capabilities = new CapabilityRegistry();
const localExecutor = new LocalImageExecutor();
let studioPromise: Promise<Studio> | undefined;
function studio(): Promise<Studio> {
  studioPromise ??= Studio.open({ dir: STUDIO_DIR });
  return studioPromise;
}

const WEB_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "web");
/** 参考图库：类型清单 + 上游 handraw-style 的预览图（README 里写了署名要求） */
const REFS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "references");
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

function json(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body, null, 2);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "content-type",
    "access-control-allow-methods": "GET,POST,OPTIONS",
  });
  res.end(payload);
}

/** 原图直接以字节返回，前端 <img src="/asset?id=…"> 用 */
async function sendAsset(res: ServerResponse, id: string): Promise<void> {
  const st = await studio();
  const entry = await st.store.find(id);
  if (!entry) {
    json(res, 404, { error: `资产不存在: ${id}` });
    return;
  }
  try {
    const buffer = await st.store.get(entry);
    res.writeHead(200, {
      "content-type": entry.mime,
      "content-length": buffer.length,
      "cache-control": "public, max-age=31536000, immutable",
      "access-control-allow-origin": "*",
    });
    res.end(buffer);
  } catch {
    json(res, 404, { error: `资产文件缺失: ${entry.path}` });
  }
}

async function sendRef(res: ServerResponse, rel: string): Promise<void> {
  const root = resolve(REFS_DIR);
  const target = resolve(root, rel);
  if (target !== root && !target.startsWith(root + sep)) {
    json(res, 400, { error: "非法的参考图路径" });
    return;
  }
  try {
    const buffer = await readFile(target);
    res.writeHead(200, {
      "content-type": REF_MIME[extname(target).toLowerCase()] ?? "application/octet-stream",
      "content-length": buffer.length,
      "cache-control": "public, max-age=86400",
      "access-control-allow-origin": "*",
    });
    res.end(buffer);
  } catch {
    json(res, 404, { error: `参考图不存在: ${rel}` });
  }
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 4 * 1024 * 1024) throw new Error("请求体超过 4MB");
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  return JSON.parse(text) as Record<string, unknown>;
}

/** 前端友好的入参 → Selection：兼容 styles / constraints / prompt / image 等旧写法 */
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

const server = createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "content-type",
      "access-control-allow-methods": "GET,POST,OPTIONS",
    });
    res.end();
    return;
  }

  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);

  try {
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      const html = await readFile(join(WEB_DIR, "index.html"));
      // 页面本身每次校验一次，避免浏览器拿着旧 HTML 而接口已是新结构
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-length": html.length, "cache-control": "no-cache" });
      res.end(html);
      return;
    }

    if (req.method === "GET" && url.pathname === "/favicon.ico") {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === "GET" && url.pathname === "/asset") {
      const id = url.searchParams.get("id") ?? "";
      await sendAsset(res, id);
      return;
    }

    if (req.method === "GET" && url.pathname === "/cases") {
      try {
        const raw = await readFile(join(REFS_DIR, "cases", "index.json"), "utf8");
        res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-cache" });
        res.end(raw);
      } catch {
        json(res, 404, { error: "案例图库缺失：references/cases/index.json" });
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/templates") {
      try {
        const dir = join(REFS_DIR, "templates");
        const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
        const categories = [];
        const items = [];
        // 同类案例缩略图：按分类分桶，再用标题的二元字重叠挑最贴近的样张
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
          /* 图库缺失时模板照常返回，只是没有参考缩略图 */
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
        categories.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
        items.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || a.code.localeCompare(b.code, "en"));
        json(res, 200, {
          version: "0.5.0",
          note: "提示词模板改编自公开的 prompt 合集，品牌与工作室名已替换为风格描述；使用前请自行核对与调整。",
          categories,
          items,
        });
      } catch {
        json(res, 404, { error: "模板库缺失：references/templates/*.json" });
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/references") {
      try {
        const manifest = JSON.parse(await readFile(join(REFS_DIR, "manifest.json"), "utf8"));
        json(res, 200, manifest);
      } catch {
        json(res, 404, { error: "参考图清单缺失：references/manifest.json" });
      }
      return;
    }

    if (req.method === "GET" && url.pathname.startsWith("/refs/")) {
      const rel = decodeURIComponent(url.pathname.slice("/refs/".length));
      await sendRef(res, rel);
      return;
    }

    if (req.method === "GET" && url.pathname === "/health") {
      json(res, 200, {
        ok: true,
        domains: gw.domains,
        stats: gw.stats(),
        executors: router.describe(gw.domains),
        configSource: loaded.source,
        configWarnings: [...loaded.warnings, ...built.errors],
        providers: capabilities.list().map((p) => ({ id: p.id, media: p.media, local: Boolean(p.local) })),
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/domains") {
      json(res, 200, { domains: gw.domains });
      return;
    }

    if (req.method === "GET" && url.pathname === "/catalog") {
      const domain = url.searchParams.get("domain") as Domain | null;
      if (domain) {
        const body = catalogOf(domain);
        json(res, body ? 200 : 404, body ?? { error: `未知媒体域 ${domain}` });
        return;
      }
      json(res, 200, Object.fromEntries(gw.domains.map((d) => [d, catalogOf(d)])));
      return;
    }

    if (req.method === "GET" && url.pathname === "/search") {
      const q = url.searchParams.get("q") ?? "";
      json(res, 200, gw.search(q, { domain: (url.searchParams.get("domain") as Domain | null) ?? undefined, limit: Number(url.searchParams.get("limit") ?? 3) }));
      return;
    }

    if (req.method === "POST" && url.pathname === "/compose") {
      const body = await readBody(req);
      const result = gw.compose(toSelection(body));
      json(res, result.ok ? 200 : 422, result);
      return;
    }

    if (req.method === "POST" && (url.pathname === "/generate" || url.pathname === "/run")) {
      const body = await readBody(req);
      const result = await gw.run(toSelection(body), { executors: built.executors });
      const first = result.execution?.assets?.[0];
      // 执行成功的产物顺手入画廊，前端下次可以直接取用
      if (result.ok && first?.b64) {
        const st = await studio();
        const entry = await st.store.put(Buffer.from(first.b64, "base64"), {
          mime: first.mime ?? "application/octet-stream",
          media: first.media ?? "image",
          ...(result.payload?.meta.actionId ? { actionId: result.payload.meta.actionId } : {}),
          ...(result.executorId ? { provider: result.executorId } : {}),
          tags: ["run"],
        });
        json(res, 200, { ...result, galleryId: entry.id });
        return;
      }
      json(res, result.ok ? 200 : 422, result);
      return;
    }

    if (req.method === "GET" && url.pathname === "/capabilities") {
      json(res, 200, { providers: capabilities.toJSON() });
      return;
    }

    if (req.method === "GET" && url.pathname === "/gallery") {
      const st = await studio();
      const id = url.searchParams.get("id");
      if (id) {
        const entry = await st.store.find(id);
        json(res, entry ? 200 : 404, entry ? { entry } : { error: `资产不存在: ${id}` });
        return;
      }
      const entries = await st.gallery({
        ...(url.searchParams.get("kind") ? { kind: url.searchParams.get("kind") as "asset" | "canvas" | "snapshot" | "text" } : {}),
        ...(url.searchParams.get("media") ? { media: url.searchParams.get("media") as "image" | "video" | "audio" } : {}),
        ...(url.searchParams.get("actionId") ? { actionId: url.searchParams.get("actionId") as string } : {}),
        limit: Number(url.searchParams.get("limit") ?? 40),
      });
      json(res, 200, { count: entries.length, entries, stats: await st.stats() });
      return;
    }

    if (req.method === "POST" && url.pathname === "/gallery") {
      const body = await readBody(req);
      const st = await studio();
      const b64 = body.b64 as string | undefined;
      const file = body.path as string | undefined;
      const buffer = b64 ? Buffer.from(b64, "base64") : file ? readFileSync(file) : undefined;
      if (!buffer) {
        json(res, 400, { error: "需要 b64 或 path 之一" });
        return;
      }
      const entry = await st.store.put(buffer, {
        mime: (body.mime as string) ?? "image/png",
        media: (body.media as "image" | "video" | "audio") ?? "image",
        actionId: body.actionId as string | undefined,
        provider: body.provider as string | undefined,
        tags: (body.tags as string[]) ?? ["import"],
        note: body.note as string | undefined,
      });
      json(res, 200, { entry });
      return;
    }

    /** 本机工具：给 assetId + task，服务端解析真实路径后交给 local 执行器 */
    if (req.method === "POST" && url.pathname === "/tools") {
      const body = await readBody(req);
      const st = await studio();
      const assetId = body.assetId as string | undefined;
      const task = body.task as string | undefined;
      if (!assetId || !task) {
        json(res, 400, { error: "assetId 与 task 必填" });
        return;
      }
      const action = TOOL_ACTION[task];
      if (!action) {
        json(res, 400, { error: `不支持的 task: ${task}（可用 ${Object.keys(TOOL_ACTION).join(", ")}）` });
        return;
      }
      const entry = await st.store.find(assetId);
      if (!entry) {
        json(res, 404, { error: `资产不存在: ${assetId}` });
        return;
      }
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
            ...(typeof result.raw?.width === "number" ? { width: result.raw.width } : {}),
            ...(typeof result.raw?.height === "number" ? { height: result.raw.height } : {}),
            note: task,
          });
      json(res, 200, { entry: out, raw: result.raw, latencyMs: result.latencyMs, bytesBefore: entry.bytes });
      return;
    }

    if (req.method === "POST" && url.pathname === "/ops") {
      const body = await readBody(req);
      const st = await studio();
      const assetId = body.assetId as string | undefined;
      if (!assetId) {
        json(res, 400, { error: "assetId 必填" });
        return;
      }
      if (body.undo) {
        json(res, 200, await st.undo(assetId));
        return;
      }
      if (body.redo) {
        json(res, 200, await st.redo(assetId));
        return;
      }
      const ops = body.ops as unknown[];
      if (!Array.isArray(ops) || !ops.length) {
        json(res, 400, { error: "ops 必须是非空数组" });
        return;
      }
      const result = await st.applyOps(assetId, ops as never, body.note as string | undefined);
      json(res, 200, result);
      return;
    }

    if (req.method === "GET" && url.pathname === "/snapshots") {
      const st = await studio();
      json(res, 200, { snapshots: await st.gallery({ kind: "snapshot", limit: Number(url.searchParams.get("limit") ?? 20) }) });
      return;
    }

    if (req.method === "POST" && url.pathname === "/snapshots") {
      const body = await readBody(req);
      const st = await studio();
      const entry = await st.snapshot((body.label as string) ?? `snap-${Date.now()}`, {
        canvasId: body.canvasId as string | undefined,
        galleryIds: body.galleryIds as string[] | undefined,
        note: body.note as string | undefined,
      });
      json(res, 200, { entry });
      return;
    }

    if (req.method === "POST" && url.pathname === "/canvas") {
      const body = await readBody(req);
      const st = await studio();
      const doc = (body.canvas ?? body) as CanvasDoc;
      const saved = await st.saveCanvas(doc, body.note as string | undefined);
      json(res, 200, saved);
      return;
    }

    if (req.method === "POST" && url.pathname === "/timeline") {
      const body = await readBody(req);
      const st = await studio();
      const timeline = (body.timeline ?? body) as Timeline;
      json(res, 200, st.planSequence(timeline));
      return;
    }

    if (req.method === "GET" && url.pathname === "/manifest") {
      const st = await studio();
      json(res, 200, await st.manifest());
      return;
    }

    json(res, 404, { error: `未知路由 ${req.method} ${url.pathname}` });
  } catch (e) {
    json(res, 500, { error: (e as Error).message });
  }
});

server.listen(PORT, () => {
  console.error(`MediaForge api listening on http://127.0.0.1:${PORT}`);
});
