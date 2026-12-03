/**
 * MilkTea API 内核（Fetch API：Request → Response）。
 *
 * 全部接口就在这一个文件里，由 app/api/[...path]/route.ts 直接调用：
 * 页面、接口、执行器都跑在同一个 Next 进程里，没有独立后端进程。
 *
 * 端点支持 /api 前缀；SchemaConfig、资产仓、执行器都来自 workspace 包。
 */
import { existsSync, readFileSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { dirname, extname, join, resolve, sep } from "node:path";
import { createGateway } from "@milktea/gateway";
import type { Domain, Selection } from "@milktea/kernel";
import {
  CapabilityRegistry,
  DeliveryError,
  buildExecutors,
  loadConfig,
  ExecutorRouter,
  isRemoteMedia,
  loadStorage,
  type StorageStatus,
} from "@milktea/kernel";
import type { CanvasDoc, DeliveryFormat, DeliveryFragment, DeliveryInput, DeliveryRaster, GalleryEntry, LayerDoc, Timeline } from "@milktea/kernel";
import { LocalImageExecutor, composeLayoutPoster, paletteHex, probeImageSize, relightImage } from "@milktea/executor-local";
import { Studio } from "@milktea/studio";
import { handleUserApi } from "./user-api";
import { handleWalletApi } from "./wallet-api";
import { buildRelightPrompt, clampInt, presetById } from "../lighting";
import { handleOpenAI, type ImageModel, type OpenAIDeps } from "./openai-api";
import { parseModerationSettings } from "./moderation";
import { createKey, listKeys, revokeKey } from "./api-keys";
import { sessionUser } from "./users";
import { chargeGeneration } from "./credits-pg";
import {
  authStatus,
  beginQQLogin,
  clearInviteCookie,
  clearSessionCookie,
  clearStateCookie,
  exchangeQQCode,
  fetchQQProfile,
  inviteCookie,
  issueSession,
  qqCallbackError,
  qqConfig,
  readInvite,
  readSession,
  verifyState,
} from "./auth";
import { COSTS, CreditsStore } from "./credits";
import { buildRankings, type RankData, type RankSource } from "./rankings";
import { buildDemoPsd } from "./demo-psd";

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
const STUDIO_DIR = process.env.MILKTEA_STUDIO_DIR ?? join(REPO_ROOT, "studio");
const CONFIG_PATH = process.env.MILKTEA_CONFIG ?? join(REPO_ROOT, "milktea.config.json");

const gw = createGateway();
const loaded = loadConfig(existsSync(/* turbopackIgnore: true */ CONFIG_PATH) ? CONFIG_PATH : undefined);
/** 内容审计（风控中心）：读 milktea.config.json 的 moderation 段；默认开启，MILKTEA_MODERATION=off 可关 */
const moderation = parseModerationSettings((loaded.config as { moderation?: unknown }).moderation);
const built = buildExecutors(loaded.config);
const router = new ExecutorRouter(built.executors);
const capabilities = new CapabilityRegistry();
const localExecutor = new LocalImageExecutor();

let studioPromise: Promise<Studio> | undefined;
// 对象存储（七牛云）：QINIU_* 环境变量优先，其次 milktea.config.json 的 storage / oss 段；都没配就走纯本地
const storageLoaded = loadStorage(CONFIG_PATH);
const storageStatus: StorageStatus = storageLoaded.status;
/** 前端展示可以直接吃 CDN；画布编辑走本地代理，避免跨域把 canvas 染脏（MF_ASSET_CDN=0 可整体关掉） */
const ASSET_CDN = process.env.MF_ASSET_CDN !== "0" && storageStatus.enabled;
const studio = (): Promise<Studio> =>
  (studioPromise ??= Studio.open({
    dir: STUDIO_DIR,
    ...(storageLoaded.storage ? { storage: storageLoaded.storage } : {}),
  }));

const credits = new CreditsStore(STUDIO_DIR);

/** 对外 /v1 接口按张计费（与站内 /generate 一致） */
const API_IMAGE_COST = 2;

/**
 * /v1 对外可用的图像模型：能力表里的 image 目标，且真的接上了非 mock 执行器。
 * 只配了 mock 时列表为空，接口直接报「上游未配置」，不拿假图应付调用方。
 */
const openaiModels: ImageModel[] = (() => {
  const targets = new Set<string>();
  for (const p of capabilities.list()) for (const t of p.targets ?? [p.id]) targets.add(t);
  const fallback = loaded.config.defaults?.rawImageTarget;
  if (fallback) targets.add(fallback);

  // 上游自己的模型名（如 MiniMax-H3-Image）也当别名，调用方可以直接照供应商文档写
  const aliasOf = (target: string): string[] => {
    const out: string[] = [];
    for (const e of loaded.config.executors ?? []) {
      if (e.type !== "http") continue;
      const t = (e as { targets?: string[] }).targets;
      const model = (e as { model?: string }).model;
      if (model && (!t || t.includes(target))) out.push(model);
    }
    return out;
  };

  const out: ImageModel[] = [];
  for (const target of targets) {
    const executor = router.pick("image", target);
    if (!executor || executor.id === "mock") continue;
    out.push({ id: target, label: capabilities.find(target)?.label ?? executor.id, target, aliases: aliasOf(target) });
  }
  return out;
})();

/** 上游能接受的尺寸：`auto` 或 256–4096 之间的 WxH */
function rawSizeOk(size: string | undefined): boolean {
  const s = (size ?? "").trim().toLowerCase();
  if (s === "auto") return true;
  const m = s.match(/^(\d{2,5})x(\d{2,5})$/);
  if (!m) return false;
  const w = Number(m[1]);
  const h = Number(m[2]);
  return w >= 256 && w <= 4096 && h >= 256 && h <= 4096;
}

const openaiDeps: OpenAIDeps = {
  models: openaiModels,
  costPerImage: API_IMAGE_COST,
  moderation,
  runImage: async (sel) => {
    const wantRef = Boolean(sel.referenceImages?.length);
    const catalog = gw.entries.get("image")?.catalog;
    // action 的 runtime 决定哪些执行目标可用（如 minimax-h3 只挂在 A-002 上），
    // 传错 action 会被 compose 回退到 dsh-images，最后落到 mock——所以这里按 target 现挑
    const candidates = catalog ? [...catalog.actions.values()].filter((a) => (a.runtime ?? []).includes(sel.target)) : [];
    const action = candidates.find((a) => (wantRef ? a.kind === "i2i" : a.kind === "t2i")) ?? candidates[0];
    if (!action) {
      return {
        ok: false,
        error: {
          code: "TARGET_NOT_SUPPORTED",
          message: `执行目标 ${sel.target} 不在任何动作的 runtime 里（图片域支持：${catalog ? [...new Set([...catalog.actions.values()].flatMap((a) => a.runtime ?? []))].join(", ") : "未知"}）`,
        },
      };
    }

    const result = await gw.run(
      {
        domain: "image",
        actionId: action.id,
        specId: sel.specId,
        customPrompt: sel.prompt,
        target: sel.target,
        ...(sel.referenceImages?.length ? { referenceImage: sel.referenceImages[0] } : {}),
        ...(sel.referenceImages?.length ? { referenceImages: sel.referenceImages } : {}),
      },
      {
        executors: built.executors,
        // 上游（MiniMax 等）吃自定义尺寸（2720x1536…），specId 只保证比例与格式，原样 size 再透传一层
        ...(rawSizeOk(sel.size) ? { params: { size: sel.size! } } : {}),
      },
    );
    // 只挂 mock 时宁可报错，也不要拿 SVG 占位图当成品返回给 API 调用方
    if (result.executorId === "mock") {
      return {
        ok: false,
        error: {
          code: "MOCK_ONLY",
          message: `执行目标 ${sel.target} 没有接上真实执行器（当前只有 mock），请检查 milktea.config.json 的上游配置`,
        },
      };
    }
    const assets = (result.execution as { assets?: Array<{ b64?: string; url?: string; mime?: string }> } | undefined)?.assets;
    return { ok: result.ok, executorId: result.executorId, error: result.error, assets };
  },
  saveAsset: async (buffer, mime, meta) => {
    const st = await studio();
    const entry = await st.store.put(buffer, {
      mime,
      media: "image",
      tags: ["api"],
      ...(typeof meta.provider === "string" ? { provider: meta.provider } : {}),
      note: `API · ${String(meta.model ?? "")}`,
      params: meta,
    });
    return { id: entry.id };
  },
  charge: (userId, cost, ref) => chargeGeneration(userId, cost, "openai.images", ref),
  assetUrl: (id, request) =>
    `${(process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/+$/, "") || new URL(request.url).origin}/api/assets/${id}`,
};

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

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-cache", ...CORS, ...headers },
  });
}

/** 302 跳转（带 Set-Cookie），用于 OAuth 发起与回调 */
function redirect(status: number, location: string, setCookies: string[] = []): Response {
  const headers: Record<string, string> = { location, ...CORS };
  if (setCookies.length) headers["set-cookie"] = setCookies.join(", ");
  return new Response(null, { status, headers });
}

/**
 * 生成类接口成功后扣积分；未登录不扣（保持匿名可用）。返回 null 表示可以继续。
 * 扣费优先级：账号密码登录（mt_session → PG 钱包）> QQ 登录（mt_qq_session → 本地积分）。
 */
async function chargeFor(request: Request, route: string, ref?: string): Promise<Response | null> {
  const cost = COSTS[route] ?? 0;
  if (!cost) return null;

  // 账号密码用户：PostgreSQL 积分钱包
  try {
    const accountUser = await sessionUser(request);
    if (accountUser) {
      const ok = await chargeGeneration(accountUser.id, cost, route, ref);
      if (!ok) {
        return json(402, {
          ok: false,
          error: `积分不足：本次需要 ${cost} 积分，可在「积分钱包」购买积分包。`,
          code: "INSUFFICIENT_CREDITS",
          required: cost,
        });
      }
      return null;
    }
  } catch {
    // 数据库暂时不可用时不阻断生成（匿名行为一致），错误由钱包接口自行暴露
    return null;
  }

  // QQ 用户：沿用本地积分账户
  const session = await readSession(request, STUDIO_DIR);
  if (!session) return null; // 匿名调用不扣费、不拦截
  const ok = await credits.canCharge(session.openid, cost);
  if (!ok) {
    return json(402, {
      ok: false,
      error: `积分不足：本次需要 ${cost} 积分，请先登录账号获取积分。`,
      code: "INSUFFICIENT_CREDITS",
      required: cost,
    });
  }
  await credits.charge(session.openid, cost, route, ref);
  return null;
}

async function readJson(request: Request, maxBytes = 4 * 1024 * 1024): Promise<Record<string, unknown>> {
  const text = (await request.text()).trim();
  if (!text) return {};
  if (text.length > maxBytes) throw new Error(`请求体超过 ${Math.round(maxBytes / 1024 / 1024)}MB`);
  return JSON.parse(text) as Record<string, unknown>;
}

async function sendAsset(id: string, opts: { local?: boolean } = {}): Promise<Response> {
  const st = await studio();
  const entry = await st.store.find(id);
  if (!entry) return json(404, { error: `资产不存在: ${id}` });
  // 已在七牛的对象直接 302 到 CDN，省掉本机流量；画布编辑用 ?local=1 走本地，避免跨域污染 canvas
  const storage = st.store.storage;
  const remote =
    entry.oss?.status === "ok"
      ? storage?.private && entry.oss.key
        ? storage.urlFor(entry.oss.key, 3600) // 私有空间现签，避免用上传时那份过期地址
        : entry.oss.url
      : "";
  if (remote && ASSET_CDN && !opts.local) {
    return new Response(null, {
      status: 302,
      headers: { location: remote, "cache-control": "public, max-age=31536000, immutable", ...CORS },
    });
  }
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
    colorIds: (body.colorIds ?? body.colors) as string[] | undefined,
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

function specForAspect(width: number, height: number): string | undefined {
  const entry = gw.entries.get("image");
  if (!entry || !width || !height) return undefined;
  const ratio = width / height;
  let best: string | undefined;
  let bestDiff = Number.POSITIVE_INFINITY;
  for (const spec of entry.catalog.specs.values()) {
    const w = (spec as { width?: number }).width;
    const h = (spec as { height?: number }).height;
    if (!w || !h) continue;
    const diff = Math.abs(Math.log(w / h / ratio));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = spec.id;
    }
  }
  return best;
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

type TplEntry = {
  code: string;
  category: string;
  title?: string;
  desc?: string;
  template?: string;
  keywords?: string[];
  thumbs?: string[];
  image?: string;
  aspect?: string;
  specId?: string;
  actionId?: string;
  structure?: string;
  light?: string;
  palette?: string;
  [k: string]: unknown;
};
type TplPack = {
  categories: Array<{ id: string; title: string; prefix?: string; accent?: string; note?: string; source?: string[]; count: number }>;
  items: TplEntry[];
};

/** 模板库只构建一次：1870 条 + 案例缩略图打分，重复请求直接复用 */
let tplCache: TplPack | null = null;

async function loadTemplateData(): Promise<TplPack> {
  if (tplCache) return tplCache;
  const dir = join(REFS_DIR, "templates");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  const categories: TplPack["categories"] = [];
  const items: TplEntry[] = [];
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
  // 样张图全局只借一次：不然同分类的模板会反复拿到同一张案例图，列表里看着像重复条目
  const usedThumbs = new Set<string>();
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
      if (usedThumbs.has(s.url) || out.includes(s.url)) continue;
      out.push(s.url);
    }
    for (const u of out) usedThumbs.add(u);
    return out;
  };
  for (const file of files) {
    const pack = JSON.parse(await readFile(join(dir, file), "utf8")) as {
      category: string;
      title: string;
      prefix?: string;
      accent?: string;
      note?: string;
      source?: string[];
      items: TplEntry[];
    };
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
  tplCache = { categories, items };
  return tplCache;
}

/** 模板库：支持 q / category / limit / offset */
async function buildTemplates(url: URL): Promise<Response> {
  try {
    const { categories, items } = await loadTemplateData();
    const qs = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const category = url.searchParams.get("category") ?? "";
    const limit = Number(url.searchParams.get("limit") ?? 0);
    const offset = Math.max(0, Number(url.searchParams.get("offset") ?? 0));

    let list = items.filter((x) => x.category !== "case");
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
      // CS 系列是案例镜像（图/正文都一样），已并入图库与首页的「案例」条目，模板库只留手写模板
      categories: categories.filter((c) => c.id !== "case"),
      items: page,
      total,
      offset,
      limit: limit > 0 ? limit : total,
    });
  } catch {
    return json(404, { error: "模板库缺失：references/templates/*.json" });
  }
}

/** 版式参考：清单里的元信息 + references/layouts/<code>.md 的完整排版提示词 */
type LayoutInfo = {
  code: string;
  title: string;
  category: string;
  aspect: string;
  specId: string;
  actionId: string;
  file: string;
  prompt: string;
  keywords: string[];
};

let layoutCache: Map<string, LayoutInfo> | null = null;

async function loadLayouts(): Promise<Map<string, LayoutInfo>> {
  if (layoutCache) return layoutCache;
  const map = new Map<string, LayoutInfo>();
  try {
    const manifest = JSON.parse(await readFile(join(REFS_DIR, "manifest.json"), "utf8")) as { types?: Array<Record<string, unknown>> };
    for (const t of manifest.types ?? []) {
      const code = String(t.code ?? "");
      if (!code) continue;
      let prompt = String(t.desc ?? "");
      try {
        const md = await readFile(join(REFS_DIR, "layouts", `${code}.md`), "utf8");
        const at = md.indexOf("排版提示词");
        if (at >= 0) {
          const body = md
            .slice(at)
            .split("\n")
            .slice(1)
            .join("\n")
            .split(/\n#{1,6}\s/)[0]
            .trim();
          if (body) prompt = body;
        }
      } catch {
        /* 没有 md 就用清单里的摘要 */
      }
      map.set(code, {
        code,
        title: String(t.title ?? code),
        category: String(t.category ?? ""),
        aspect: String(t.aspect ?? ""),
        specId: String(t.specId ?? "SP-01"),
        actionId: String(t.actionId ?? "A-002"),
        file: String(t.file ?? ""),
        prompt,
        keywords: Array.isArray(t.keywords) ? (t.keywords as string[]) : [],
      });
    }
  } catch {
    /* 清单缺失时返回空表 */
  }
  layoutCache = map;
  return map;
}

const REF_TITLE: Record<string, string> = {
  social: "社媒卡",
  infographic: "信息图",
  comic: "漫画分镜",
  ip: "IP 设计",
  ecommerce: "电商",
};
const CASE_TITLE: Record<string, string> = {
  photo: "照片",
  handdrawn: "手绘",
  magazine: "杂志海报",
  knowledge: "知识图解",
  figurine: "3D手办",
  sticker: "表情",
  illustration: "插画",
  product: "产品",
  comic: "漫画",
};

/** 案例没有 actionId/specId，按分类给默认组合（与前端 CASE_COMBO 一致） */
const CASE_COMBO: Record<string, { actionId: string; specId: string }> = {
  illustration: { actionId: "A-001", specId: "SP-01" },
  knowledge: { actionId: "A-001", specId: "SP-03" },
  handdrawn: { actionId: "A-001", specId: "SP-02" },
  sticker: { actionId: "A-001", specId: "SP-01" },
  magazine: { actionId: "A-001", specId: "SP-03" },
  figurine: { actionId: "A-001", specId: "SP-01" },
  photo: { actionId: "A-002", specId: "SP-02" },
  comic: { actionId: "A-001", specId: "SP-02" },
  product: { actionId: "A-002", specId: "SP-01" },
};

export type LibEntry = {
  kind: "ref" | "tpl" | "case";
  code: string;
  cat: string;
  catKey: string;
  catTitle: string;
  title: string;
  img: string;
  aspect: string;
  hay: string;
  /** 提示词正文：版式是排版说明，模板是 template，案例是原始 prompt */
  prompt: string;
  actionId: string;
  specId: string;
  keywords: string[];
  /** 案例条目上挂的派生模板参数（结构 / 光影 / 配色 / 情绪），来自 CS 系列 */
  tpl?: unknown;
  /** 同一张图的旧编号（CS-xxxx），独立页用它 301 到当前条目 */
  alias?: string[];
  ref?: unknown;
  kase?: unknown;
};

export type LibraryData = {
  entries: LibEntry[];
  catTitles: Record<string, string>;
  sources: unknown[];
  /** 旧编号 → 现行编号，小写，供 /library/[code] 做永久跳转 */
  aliases: Record<string, string>;
};

let libCache: LibraryData | null = null;

/** 图库全量条目 + 分类标题：列表页、详情页、sitemap 共用一份 */
export async function getLibraryData(): Promise<LibraryData> {
  if (libCache) return libCache;
  try {
    const [tpls, refsRaw, casesRaw] = await Promise.all([
      loadTemplateData(),
      readFile(join(REFS_DIR, "manifest.json"), "utf8").catch(() => ""),
      readFile(join(REFS_DIR, "cases", "index.json"), "utf8").catch(() => ""),
    ]);
    const refs = refsRaw ? (JSON.parse(refsRaw) as { types?: Array<Record<string, unknown>> }) : {};
    const cases = casesRaw ? (JSON.parse(casesRaw) as { items?: Array<Record<string, unknown>>; sources?: unknown[] }) : {};

    const entries: LibEntry[] = [];
    const layouts = await loadLayouts();
    // CS 系列模板是案例的镜像：图、标题、正文都同源，图库里再出一张卡就是同一张图重复两次。
    // 这里按图片路径建索引，只保留案例条目并把模板参数挂上去，模板编号记进 aliases 供旧链接跳转。
    const caseTplByImage = new Map<string, TplEntry>();
    for (const t of tpls.items) {
      if (t.category === "case" && typeof t.image === "string") caseTplByImage.set(t.image, t);
    }
    const aliases: Record<string, string> = {};
    for (const t of refs.types ?? []) {
      const cat = String(t.category ?? "");
      const file = String(t.file ?? "");
      const code = String(t.code);
      const full = layouts.get(code);
      const prompt = full?.prompt ?? String(t.desc ?? "");
      entries.push({
        kind: "ref",
        code,
        cat,
        catKey: `ref:${cat}`,
        catTitle: REF_TITLE[cat] || cat,
        title: String(t.title ?? t.code),
        img: file ? `/api/refs/cases/handraw/types/${file}` : "",
        aspect: String(t.aspect ?? ""),
        hay: `${t.code} ${t.title ?? ""} ${t.desc ?? ""} ${(Array.isArray(t.keywords) ? t.keywords.join(" ") : "")}`.toLowerCase(),
        prompt,
        actionId: String(t.actionId ?? "A-001"),
        specId: String(t.specId ?? "SP-01"),
        keywords: Array.isArray(t.keywords) ? (t.keywords as string[]) : [],
        ref: { ...t, prompt },
      });
    }
    for (const t of tpls.items) {
      // CS 系列（category = case）不单独出卡：下面案例条目会合并它的参数
      if (t.category === "case") continue;
      entries.push({
        kind: "tpl",
        code: t.code,
        cat: t.category,
        catKey: t.category,
        catTitle: tpls.categories.find((c) => c.id === t.category)?.title ?? t.category,
        title: t.title ?? t.code,
        // 模板没有自己的图，也不再借案例样张当封面（会和案例条目撞图），前端用文字封面渲染
        img: "",
        aspect: t.aspect ?? "",
        hay: `${t.code} ${t.title ?? ""} ${t.desc ?? ""} ${(t.keywords ?? []).join(" ")} ${t.template ?? ""}`.toLowerCase(),
        prompt: t.template ?? t.desc ?? "",
        actionId: t.actionId ?? "A-001",
        specId: t.specId ?? "SP-01",
        keywords: t.keywords ?? [],
        tpl: t,
      });
    }
    for (const c of cases.items ?? []) {
      const cat = String(c.category ?? "");
      const file = String(c.file ?? "");
      const combo = CASE_COMBO[cat] ?? { actionId: "A-001", specId: "SP-01" };
      const tpl = file ? caseTplByImage.get(file) : undefined;
      const tplCode = tpl ? String(tpl.code) : "";
      if (tplCode) aliases[tplCode.toLowerCase()] = String(c.id);
      entries.push({
        kind: "case",
        code: String(c.id),
        cat,
        catKey: cat,
        catTitle: CASE_TITLE[cat] || cat,
        title: String(c.title ?? c.id),
        img: file ? `/api/refs/${file}` : "",
        aspect: c.w && c.h ? `${c.w}:${c.h}` : "",
        hay: `${c.id} ${tplCode} ${c.title ?? ""} ${c.prompt ?? ""} ${c.source ?? ""}`.toLowerCase(),
        prompt: String(c.prompt ?? ""),
        actionId: combo.actionId,
        specId: combo.specId,
        keywords: [String(c.category ?? ""), String(c.source ?? "")].filter(Boolean),
        ...(tpl ? { tpl } : {}),
        ...(tplCode ? { alias: [tplCode] } : {}),
        kase: c,
      });
    }

    const catTitles: Record<string, string> = {};
    for (const c of tpls.categories) catTitles[c.id] = c.title;
    for (const [k, v] of Object.entries(CASE_TITLE)) if (!catTitles[k]) catTitles[k] = v;

    libCache = { entries, catTitles, sources: cases.sources ?? [], aliases };
    return libCache;
  } catch {
    return { entries: [], catTitles: {}, sources: [], aliases: {} };
  }
}

/* ---------------- 首页排行榜 ---------------------------- */

/**
 * 站内复用计数：画廊里每次「二次创作」都会记下引用的版式 / 案例 / 模板，
 * 按这些参数聚合就是热榜唯一的真实信号；没有复用记录时热榜退化为精选权重。
 */
async function loadReuseCounts(): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  try {
    const st = await studio();
    const list = await st.gallery({ limit: 2000 });
    const bump = (key: string) => {
      if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
    };
    for (const e of list) {
      const p = (e.params ?? {}) as Record<string, unknown>;
      const refCode = String(p.refCode ?? "").trim();
      if (refCode) bump(`ref:${refCode}`);
      const sourceFile = String(p.sourceFile ?? "").trim();
      if (sourceFile) bump(`case:${sourceFile}`);
      const tplCode = String(p.tplCode ?? p.templateCode ?? "").trim();
      if (tplCode) bump(`tpl:${tplCode}`);
    }
  } catch {
    /* 画廊读不出来不影响首页：热榜按精选权重补位 */
  }
  return counts;
}

let rankCache: { at: number; data: RankData } | null = null;

/** 首页排行榜：最新 / 最热 / 精选三个维度 × 九个分类，每榜前 8 条 */
export async function getRankingData(): Promise<RankData> {
  const now = Date.now();
  // 与首页 revalidate 一致：一小时重算一次，避免每个请求都扫一遍画廊
  if (rankCache && now - rankCache.at < 3_600_000) return rankCache.data;

  const { entries, sources } = await getLibraryData();
  const usage = await loadReuseCounts();

  const names = new Map<string, string>();
  for (const raw of sources) {
    const s = raw as { id?: string; name?: string };
    if (s?.id) names.set(s.id, s.name ?? s.id);
  }
  // 采集仓库名太长（Awesome-Nano-Banana-images），榜单里只留能认出来的短名
  const label = (id: string): string => {
    const name = names.get(id) ?? id;
    const short = name
      .replace(/^awesome[-_]?/i, "")
      .replace(/[-_ ]*images?$/i, "")
      .replace(/[-_]+$/, "")
      .trim();
    return (short || id).slice(0, 18);
  };

  const src: RankSource[] = entries.map((e, i) => {
    const kase = (e.kase ?? {}) as { file?: string; source?: string };
    const tpl = (e.tpl ?? {}) as { structure?: string; light?: string; palette?: string };
    return {
      code: e.code,
      kind: e.kind,
      cat: e.cat,
      catTitle: e.catTitle,
      title: e.title,
      img: e.img,
      aspect: e.aspect,
      prompt: e.prompt,
      keywords: e.keywords,
      source:
        e.kind === "case" ? label(kase.source ?? "采集案例") : e.kind === "tpl" ? "提示词模板" : "版式参考",
      usageKey: e.kind === "case" && kase.file ? `case:${kase.file}` : `${e.kind}:${e.code}`,
      hasTpl: Boolean(tpl.structure && tpl.light && tpl.palette),
      seq: i,
    };
  });

  const data = buildRankings(src, usage);
  rankCache = { at: now, data };
  return data;
}

/** 图库页聚合：版式 + 模板 + 案例混排，服务端过滤 / 分页 / 面元计数 */async function buildLibrary(url: URL): Promise<Response> {
  try {
    const { entries, catTitles, sources } = await getLibraryData();

    const qs = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const kind = url.searchParams.get("kind") ?? "all";
    const cat = url.searchParams.get("cat") ?? "all";
    const limit = Math.max(0, Number(url.searchParams.get("limit") ?? 60));
    const offset = Math.max(0, Number(url.searchParams.get("offset") ?? 0));

    const facets: Record<string, number> = { all: entries.length };
    for (const e of entries) facets[e.kind] = (facets[e.kind] || 0) + 1;

    const pool = kind === "all" ? entries : entries.filter((e) => e.kind === kind);
    const catCounts: Record<string, number> = { all: pool.length };
    for (const e of pool) catCounts[e.catKey] = (catCounts[e.catKey] || 0) + 1;

    let list = pool;
    if (cat !== "all") list = list.filter((e) => e.catKey === cat);
    if (qs) list = list.filter((e) => e.hay.includes(qs));

    const total = list.length;
    const items = limit > 0 ? list.slice(offset, offset + limit) : list;
    return json(200, {
      version: "0.5.0",
      items,
      total,
      offset,
      limit: limit > 0 ? limit : total,
      facets,
      catCounts,
      catTitles,
      sources,
    });
  } catch {
    return json(404, { error: "图库数据缺失：references/manifest.json 或 references/templates/*.json" });
  }
}

/** 智能体推荐：把一句自然语言需求落成「版式 + 画风 + 主题色 + 中英双语提示词」 */
type StyleItem = { id: string; name?: string; zh?: string; en?: string; family?: string; tags?: string[] };
type ColorItem = { id: string; name?: string; zh?: string; en?: string; promptZh?: string; promptEn?: string; family?: string; tags?: string[] };

let artCache: { styles: StyleItem[]; colors: ColorItem[] } | null = null;

async function loadArtCatalog(): Promise<{ styles: StyleItem[]; colors: ColorItem[] }> {
  if (artCache) return artCache;
  const stylesDir = join(REPO_ROOT, "packages", "domain-image", "catalog", "styles");
  const colorsDir = join(REPO_ROOT, "packages", "domain-image", "catalog", "colors");
  const readAll = async <T,>(dir: string): Promise<T[]> => {
    try {
      const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
      const out: T[] = [];
      for (const f of files) out.push(JSON.parse(await readFile(join(dir, f), "utf8")) as T);
      return out;
    } catch {
      return [];
    }
  };
  const [styles, colors] = await Promise.all([readAll<StyleItem>(stylesDir), readAll<ColorItem>(colorsDir)]);
  artCache = { styles, colors };
  return artCache;
}

const STYLE_HINTS: Array<[RegExp, string[]]> = [
  [/治愈|温暖|松弛|绘本|儿童|童话|故事|猫咪|狗|动物|宠物/, ["S-012", "S-002"]],
  [/国风|水墨|书法|节气|东方|古风|山水|留白/, ["S-003"]],
  [/动漫|二次元|头像|角色|番剧|少女|日系/, ["S-004"]],
  [/水彩|清新|淡彩|温柔|植物|春天|自然/, ["S-013", "S-002"]],
  [/扁平|图标|logo|LOGO|UI|界面|品牌|商业|Banner/i, ["S-006", "S-009"]],
  [/3D|手办|盲盒|IP|立体|建模|黏土/, ["S-007"]],
  [/复古|印刷|杂志|报纸|怀旧|港风|Riso/i, ["S-008"]],
  [/极简|线描|简约|黑白|性冷淡/, ["S-009"]],
  [/像素|游戏|8bit|电子/, ["S-010"]],
  [/摄影|写实|照片|真实|胶片|电影感/, ["S-011"]],
  [/油画|厚涂|艺术|古典|表现主义/, ["S-005"]],
];
const TEMPLATE_HINTS: Array<[RegExp, string[]]> = [
  [/海报|节气|节日|主视觉|宣发|封面|banner|Banner/, ["magazine", "knowledge"]],
  [/信息图|流程图|步骤|清单|攻略|指南|时间轴|科普|知识/, ["knowledge", "magazine"]],
  [/漫画|分镜|条漫|剧情|四格|故事板/, ["comic", "illustration"]],
  [/产品|电商|详情页|带货|商品|包装/, ["product"]],
  [/表情|贴纸|表情包|meme|梗图/i, ["sticker"]],
  [/头像|角色|人设|IP|盲盒|手办/, ["figurine", "illustration"]],
  [/手绘|插画|涂鸦|治愈|简笔/, ["handdrawn", "illustration"]],
  [/摄影|照片|写实/, ["photo"]],
];
const COLOR_HINTS: Array<[RegExp, string[]]> = [
  [/科技|未来|数码|AI|赛博|电子|数据/, ["C-01", "C-04", "C-35"]],
  [/国风|水墨|传统|节气|东方|古风/, ["C-15", "C-29", "C-30"]],
  [/复古|怀旧|胶片|老照片|港风/, ["C-17", "C-28", "C-33"]],
  [/清新|春|植物|自然|森系/, ["C-09", "C-07", "C-13"]],
  [/夜|深|神秘|宇宙|星空/, ["C-03", "C-05", "C-24"]],
  [/节日|新年|喜庆|红火|开业/, ["C-16", "C-15", "C-25"]],
  [/少女|甜|浪漫|婚礼|恋爱/, ["C-21", "C-23", "C-19"]],
  [/高级|极简|性冷淡|黑白|克制/, ["C-32", "C-30", "C-31"]],
  [/海|水|天空|蓝/, ["C-08", "C-06", "C-01"]],
  [/治愈|温暖|秋|奶茶|咖啡|午后|晒太阳|居家/, ["C-26", "C-34", "C-21"]],
];

async function recommendAgent(request: Request): Promise<Response> {
  const body = (await readJson(request)) as {
    brief?: string;
    mode?: "pure" | "text" | "poster";
    templateCode?: string;
    styleId?: string;
    colorId?: string;
  };
  const brief = String(body.brief ?? "").trim();
  if (!brief) return json(422, { ok: false, error: "先写一句想画什么" });
  const mode = body.mode === "text" || body.mode === "poster" ? body.mode : "pure";

  const tpls = await loadTemplateData();
  const { styles, colors } = await loadArtCatalog();
  const grams = (s: string): Set<string> => {
    const t = String(s || "").toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");
    const set = new Set<string>();
    for (let i = 0; i < t.length - 1; i++) set.add(t.slice(i, i + 2));
    return set;
  };
  const qGrams = grams(brief);
  const overlap = (text: string): number => {
    const g = grams(text);
    let hit = 0;
    for (const w of qGrams) if (g.has(w)) hit++;
    return hit;
  };
  const matched = (text: string): string[] => {
    const g = grams(text);
    return [...qGrams].filter((w) => g.has(w));
  };

  // 1. 模板：先按意图归大类，再在该类里按关键词打分
  let tpl = body.templateCode ? tpls.items.find((t) => t.code === body.templateCode) : undefined;
  let category = tpl?.category ?? "";
  if (!tpl) {
    for (const [re, cats] of TEMPLATE_HINTS) {
      if (re.test(brief)) {
        category = cats.find((c) => tpls.items.some((t) => t.category === c)) ?? "";
        if (category) break;
      }
    }
    if (!category) category = "handdrawn";
    // 同分时优先意图大类，但关键词命中更多的模板可以跨类胜出（避免大类里随便取第一条）
    tpl = tpls.items
      .map((t) => ({ t, s: overlap(`${t.title} ${t.desc ?? ""} ${(t.keywords ?? []).join(" ")} ${t.template ?? ""}`) * 10 + (t.category === category ? 60 : 0) }))
      .sort((a, b) => b.s - a.s || a.t.code.localeCompare(b.t.code, "en"))[0]?.t;
  }
  if (!tpl) return json(404, { ok: false, error: "模板库为空" });
  const catTitle = tpls.categories.find((c) => c.id === tpl.category)?.title ?? tpl.category;

  // 2. 画风：指定优先，其次意图映射，最后按标签重叠
  let style = body.styleId ? styles.find((s) => s.id === body.styleId) : undefined;
  let styleWhy = "按你指定的风格";
  if (!style) {
    for (const [re, ids] of STYLE_HINTS) {
      if (!re.test(brief)) continue;
      const hit = ids.find((id) => styles.some((s) => s.id === id));
      if (hit) {
        style = styles.find((s) => s.id === hit);
        const word = re.exec(brief)?.[0] ?? "这类";
        styleWhy = `需求里有「${word}」倾向，匹配 ${style?.name ?? hit}`;
        break;
      }
    }
  }
  if (!style) {
    style = styles
      .map((s) => ({ s, v: overlap(`${s.name ?? ""} ${s.zh ?? ""} ${s.en ?? ""} ${(s.tags ?? []).join(" ")}`) }))
      .sort((a, b) => b.v - a.v)[0]?.s;
    styleWhy = style ? "按标签相似度取最接近的画风" : "";
  }

  // 3. 主题色：主色 + 点缀色，取暖色/邻近色里的一深一浅
  const colorHint = COLOR_HINTS.find(([re]) => re.test(brief));
  const colorIds = colorHint?.[1] ?? ["C-26", "C-34", "C-15"];
  const primary = body.colorId ? colors.find((c) => c.id === body.colorId) : colors.find((c) => c.id === colorIds[0]);
  const accent = colors.find((c) => c.id === colorIds[1] && c.id !== primary?.id) ?? colors.find((c) => c.id !== primary?.id);
  const colorWord = colorHint ? (colorHint[0].exec(brief)?.[0] ?? "温和") : "";
  const colorWhy = body.colorId
    ? "按你指定的主题色"
    : colorWord
      ? `需求里有「${colorWord}」，主色 ${primary?.zh ?? "暖橙"}，点缀 ${accent?.zh ?? "奶油白"}`
      : `按通用暖色打底，主色 ${primary?.zh ?? "暖橙"}，点缀 ${accent?.zh ?? "奶油白"}`;

  const fillTokens = (text: string) => text.replace(/\{([^{}]+)\}/g, () => brief);
  const bodyZh = fillTokens(tpl.template ?? tpl.title ?? "");
  const modeZh =
    mode === "text"
      ? `图文模式：保留主题原文「${brief}」，让文字参与构图，图文一体。`
      : mode === "poster"
        ? `海报模式：先设计画面隐喻再出图，主标题明显，小字少或不要。主题：${brief}。`
        : `纯图模式：画面不出现任何文字，由「${brief}」决定内容。`;
  const promptZh = [bodyZh, `画风：${style?.zh ?? ""}${style?.name ? `（${style.name}）` : ""}`, primary?.promptZh ?? "", accent ? `点缀色：${accent.zh}。` : "", modeZh, `画幅：${tpl.aspect || "按模板"}。`]
    .filter(Boolean)
    .join("\n");
  const modeEn =
    mode === "text"
      ? "Typography mode: keep the theme text in the composition, text and image as one."
      : mode === "poster"
        ? "Poster mode: design a visual metaphor first, strong headline, minimal secondary text."
        : "Pure image mode: no text in the image.";
  const promptEn = [
    style?.en ? `${style.en}.` : "",
    primary?.promptEn ?? "",
    accent ? `Accent color: ${accent.en || accent.zh}.` : "",
    `Subject: ${brief}.`,
    modeEn,
    `Aspect ratio: ${tpl.aspect || "template default"}.`,
  ]
    .filter(Boolean)
    .join(" ");

  const reasons = [
    `版式 ${tpl.code} · ${tpl.title}：归到「${catTitle}」，${matched(`${tpl.title} ${(tpl.keywords ?? []).join(" ")}`).slice(0, 3).join("、") ? `命中「${matched(`${tpl.title} ${(tpl.keywords ?? []).join(" ")}`).slice(0, 3).join("、")}」` : "按大类取靠前模板"}。`,
    style ? `画风 ${style.id} · ${style.name}：${styleWhy}，${style.zh ?? ""}` : "",
    primary ? `主题色 ${primary.id} · ${primary.zh}：${colorWhy}` : "",
    mode === "text" ? "图文模式：文字会进画面，适合金句、海报、社媒配图。" : mode === "poster" ? "海报模式：只给结构化字段，剩下交给生图模型。" : "纯图模式：文字不出现，适合插画、配图。",
  ].filter(Boolean);

  return json(200, {
    ok: true,
    brief,
    mode,
    category,
    catTitle,
    template: tpl,
    style,
    colors: [primary, accent].filter(Boolean),
    reasons,
    promptZh,
    promptEn,
  });
}


/** 密钥管理的 HTTP 层；返回 undefined 表示路径不归它管 */
async function handleKeys(request: Request, pathname: string, method: string): Promise<Response | undefined> {
  if (!(pathname === "/keys" || pathname.startsWith("/keys/"))) return undefined;
  try {
    const user = await sessionUser(request);
    if (!user) return json(401, { error: "请先登录后再管理 API 密钥" });

    if (method === "GET" && pathname === "/keys") {
      return json(200, {
        items: await listKeys(user.id),
        endpoint: "/v1/images/generations",
        models: openaiModels,
        costPerImage: API_IMAGE_COST,
      });
    }

    if (method === "POST" && pathname === "/keys") {
      const body = await readJson(request).catch(() => ({}) as Record<string, unknown>);
      const { key, secret } = await createKey(user.id, String(body.name ?? ""));
      return json(201, { key, secret });
    }

    const matched = pathname.match(/^\/keys\/([^/]+)$/);
    if (matched && method === "DELETE") return json(200, { key: await revokeKey(user.id, decodeURIComponent(matched[1])) });

    return json(404, { error: `未知密钥操作 ${method} ${pathname}` });
  } catch (e) {
    const status = (e as { status?: number }).status ?? 500;
    return json(status, { error: `密钥服务错误：${(e as Error).message ?? e}` });
  }
}

export async function handleApi(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const pathname = url.pathname.startsWith("/api/") ? url.pathname.slice(4) : url.pathname;
  const method = request.method.toUpperCase();

  if (method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

  // OpenAI 兼容的对外接口：/v1/models、/v1/images/generations、/v1/images/edits（Bearer API 密钥）
  const openaiRoute = await handleOpenAI(request, pathname, method, openaiDeps);
  if (openaiRoute) return openaiRoute;

  // API 密钥管理：登录用户在网页上自助创建 / 吊销，供外部程序调 /v1
  const keyRoute = await handleKeys(request, pathname, method);
  if (keyRoute) return keyRoute;

  // 用户系统：注册 / 登录 / 会话 / 管理员增删改查（独立实现，失败不影响其余工作台接口）
  const userRoute = await handleUserApi(request, pathname, method);
  if (userRoute) return userRoute;

  // 积分钱包：PG 账号的余额 / 流水 / 积分包 / 订单与管理接口
  const walletRoute = await handleWalletApi(request, pathname, method);
  if (walletRoute) return walletRoute;

  try {
    /* ---------------- QQ 登录与积分 ----------------
     * 注意：/auth/* 由并行的用户系统（handleUserApi）接管，QQ 这套统一用 /qq/* 前缀，
     * 会话 cookie 也用独立名字 mt_qq_session，两套登录互不干扰。
     */
    if (method === "GET" && pathname === "/qq/status") {
      return json(200, authStatus());
    }

    if (method === "POST" && pathname === "/qq/begin") {
      const cfg = qqConfig();
      if (!cfg) return json(503, { ok: false, error: authStatus().hint, code: "QQ_NOT_CONFIGURED" });
      // 支持邀请链接发起的登录：{ invite: "XXXXXXXX" } —— 暂存在 HttpOnly cookie，回调时消费
      const body = (await request.json().catch(() => ({}))) as { invite?: unknown };
      const invite = typeof body.invite === "string" ? body.invite.trim().toUpperCase().slice(0, 16) : "";
      const begin = beginQQLogin(cfg);
      const cookies = invite ? [begin.setCookie, inviteCookie(invite)] : [begin.setCookie];
      return json(200, { ok: true, url: begin.url }, { "set-cookie": cookies.join(", ") });
    }

    if (method === "GET" && pathname === "/qq/callback") {
      const cfg = qqConfig();
      if (!cfg) return json(503, { ok: false, error: authStatus().hint, code: "QQ_NOT_CONFIGURED" });
      const err = qqCallbackError(url.searchParams);
      if (err) return json(400, { ok: false, error: err });
      if (!verifyState(request, url.searchParams)) {
        return json(400, { ok: false, error: "登录状态校验失败，请重新发起登录。", code: "BAD_STATE" });
      }
      const code = url.searchParams.get("code");
      if (!code) return json(400, { ok: false, error: "QQ 回调缺少授权码。" });
      try {
        const token = await exchangeQQCode(cfg, code);
        const profile = await fetchQQProfile(cfg, token);
        // 邀请关系只在首次登录写一次；老账户重新登录不会被计入邀请数
        const account = await credits.ensure(token.openid, profile, { invite: readInvite(request) });
        const cookie = await issueSession(
          { openid: token.openid, nickname: account.nickname, avatar: account.avatar },
          STUDIO_DIR,
        );
        return redirect(302, "/", [cookie, clearStateCookie(), clearInviteCookie()]);
      } catch (e) {
        return json(502, { ok: false, error: `QQ 登录失败：${(e as Error).message}` });
      }
    }

    if (method === "GET" && pathname === "/qq/me") {
      const session = await readSession(request, STUDIO_DIR);
      if (!session) return json(200, { loggedIn: false, user: null });
      const account = await credits.get(session.openid);
      return json(200, {
        loggedIn: true,
        user: { openid: session.openid, nickname: session.nickname, avatar: session.avatar },
        credits: account?.credits ?? 0,
      });
    }

    if (method === "POST" && pathname === "/qq/logout") {
      return json(200, { ok: true }, { "set-cookie": clearSessionCookie() });
    }

    /* ---------------- 邀请 ----------------
     * 邀请码跟着 QQ 账户走：好友通过 /login?invite=CODE 首次 QQ 登录即建立关系，
     * 之后每次登录都不会重复计数；邀请数按 accounts.json 里的 invitedBy 现算。
     */
    if (method === "GET" && pathname === "/invite/me") {
      const session = await readSession(request, STUDIO_DIR);
      if (!session) return json(401, { ok: false, error: "请先登录" });
      const account = await credits.ensure(session.openid, { nickname: session.nickname, avatar: session.avatar });
      const summary = await credits.inviteSummary(account.openid);
      return json(200, { ok: true, ...summary });
    }

    if (method === "GET" && pathname === "/invite/verify") {
      const code = (url.searchParams.get("code") ?? "").trim().slice(0, 16);
      const referrer = code ? await credits.verifyInvite(code) : null;
      return json(200, { ok: true, valid: Boolean(referrer), referrer });
    }

    if (method === "GET" && pathname === "/credits") {
      const session = await readSession(request, STUDIO_DIR);
      if (!session) return json(200, { loggedIn: false, credits: 0, ledger: [] });
      const account = await credits.get(session.openid);
      return json(200, {
        loggedIn: true,
        credits: account?.credits ?? 0,
        ledger: account?.ledger ?? [],
      });
    }

    if (method === "GET" && pathname === "/health") {
      return json(200, {
        ok: true,
        domains: gw.domains,
        stats: gw.stats(),
        executors: router.describe(gw.domains),
        configSource: loaded.source,
        configWarnings: [...loaded.warnings, ...built.errors],
        providers: capabilities.list().map((p) => ({ id: p.id, media: p.media, local: Boolean(p.local) })),
        storage: { ...storageStatus, cdnRedirect: ASSET_CDN },
      });
    }

    if (method === "GET" && pathname === "/storage") {
      const st = await studio();
      return json(200, {
        ok: storageStatus.enabled,
        ...storageStatus,
        cdnRedirect: ASSET_CDN,
        pendingUploads: storageStatus.enabled
          ? (await st.store.list()).filter((e) => e.oss?.status !== "ok" && isRemoteMedia(e.mime, e.media)).length
          : 0,
      });
    }

    /** 把配置七牛之前产生的存量图片补传上去；一次最多 200 条，避免打满带宽 */
    if (method === "POST" && pathname === "/storage/sync") {
      const st = await studio();
      if (!st.store.storage) {
        return json(409, {
          ok: false,
          error: "没有可用的对象存储：请配置 QINIU_ACCESS_KEY / QINIU_SECRET_KEY / QINIU_BUCKET / QINIU_DOMAIN 后重启服务",
        });
      }
      const body = await readJson(request).catch(() => ({}) as Record<string, unknown>);
      const raw = Number(body.limit ?? url.searchParams.get("limit") ?? 20);
      const limit = Number.isFinite(raw) ? Math.min(Math.max(1, Math.trunc(raw)), 200) : 20;
      const result = await st.store.syncRemote(limit);
      return json(200, { ok: true, limit, ...result });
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

    if (method === "POST" && pathname === "/agent/recommend") return recommendAgent(request);

    if (method === "POST" && pathname === "/compose") {
      const result = gw.compose(toSelection(await readJson(request)));
      if (result.ok) {
        const blocked = await chargeFor(request, "/compose");
        if (blocked) return blocked;
      }
      return json(result.ok ? 200 : 422, result);
    }

    if (method === "POST" && (pathname === "/generate" || pathname === "/run")) {
      const body = await readJson(request);
      const selection = toSelection(body);
      // 前端只能给资产编号，路径由服务端解析，避免把本地路径暴露到浏览器
      const refAssetId = body.referenceAssetId as string | undefined;
      if (refAssetId) {
        const st = await studio();
        const ref = await st.store.find(refAssetId);
        if (ref) selection.referenceImage = join(st.store.dir, ref.path);
      }
      const result = await gw.run(selection, { executors: built.executors });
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
        const blocked = await chargeFor(request, pathname, entry.id);
        if (blocked) return blocked;
        return json(200, { ...result, galleryId: entry.id });
      }
      return json(result.ok ? 200 : 422, result);
    }

    if (method === "GET" && pathname === "/colors") {
      const { colors } = await loadArtCatalog();
      return json(
        200,
        {
          colors: colors.map((c) => ({
            id: c.id,
            zh: c.zh ?? c.name ?? c.id,
            name: c.name ?? c.zh ?? c.id,
            family: c.family ?? "",
            hex: paletteHex(c.zh ?? c.name, c.family),
          })),
        },
      );
    }

    /**
     * 二次创作：拿「图库里选中那张图的版式参数」+ 用户上传的产品图，重排一张新图。
     * 有图生图模型就走模型；只有 mock 时回落到本机版式合成，保证一定有成品。
     */
    if (method === "POST" && pathname === "/remix") {
      const body = await readJson(request);
      const st = await studio();
      const productId = String(body.productAssetId ?? "");
      const product = productId ? await st.store.find(productId) : undefined;
      if (!product) return json(400, { ok: false, error: "先上传一张产品图" });
      const productPath = join(st.store.dir, product.path);
      const productBuffer = await st.store.get(product);

      // 选中案例图（case 二次创作）：从 references/ 安全读出，作为视觉参考铺进本机合成
      const sourceFile = String(body.sourceFile ?? "").replace(/^\/+/, "");
      let sourceImage: Buffer | undefined;
      let sourceImagePath: string | undefined;
      if (sourceFile) {
        const root = resolve(REFS_DIR);
        const target = resolve(root, sourceFile);
        if (target === root || target.startsWith(root + sep)) {
          sourceImage = await readFile(target).catch(() => undefined);
          if (sourceImage) sourceImagePath = target;
        }
      }
      // 首页「最新」的已有作品作为参考图：从画廊按 id 取回原图
      const sourceAssetId = String(body.sourceAssetId ?? "");
      if (!sourceImage && sourceAssetId) {
        const refEntry = await st.store.find(sourceAssetId);
        if (refEntry) {
          sourceImage = await st.store.get(refEntry).catch(() => undefined);
          if (sourceImage) sourceImagePath = join(st.store.dir, refEntry.path);
        }
      }
      // 双参考图：产品图在前、选中样张在后，一并交给模型执行器（如 minimax-h3）
      const referenceImages = [productPath, sourceImagePath].filter((p): p is string => Boolean(p));

      const layouts = await loadLayouts();
      const refCode = String(body.refCode ?? "");
      const layout = layouts.get(refCode);
      const remixSource = refCode || (sourceFile ? `参考 ${sourceFile.split("/").pop()}` : sourceAssetId ? `作品 ${sourceAssetId.slice(0, 8)}` : "自定义");
      const actionId = String(body.actionId ?? layout?.actionId ?? "A-002");
      const specId = String(body.specId ?? layout?.specId ?? "SP-01");
      const styleIds = Array.isArray(body.styleIds) ? (body.styleIds as string[]).filter(Boolean) : [];
      const colorIds = Array.isArray(body.colorIds) ? (body.colorIds as string[]).filter(Boolean) : [];
      const title = String(body.title ?? "").trim() || layout?.title || "我的产品";
      const subtitle = String(body.subtitle ?? "").trim();
      const points = (Array.isArray(body.points) ? body.points : []).map((p) => String(p).trim()).filter(Boolean).slice(0, 5);
      // 版式库有 layout 提示词；case/模板则用选中图自带的提示词，避免退化成通用文案
      const sourcePrompt = String(body.sourcePrompt ?? "").trim();
      const basePrompt =
        layout?.prompt || sourcePrompt || "参考选中图片的版式与画风，把主体换成我的产品重新排版。";
      const prompt =
        String(body.customPrompt ?? "").trim() ||
        [
          basePrompt,
          `商品主体：${title}。`,
          subtitle ? `一句话卖点：${subtitle}。` : "",
          points.length ? `核心卖点：${points.join("；")}。` : "",
          "商品保持写实质感，文字清晰可读，不出现水印。",
        ]
          .filter(Boolean)
          .join("\n");

      // 1) 先按标准链路跑一遍：有真实执行器时就是图生图
      let modelResult: Awaited<ReturnType<typeof gw.run>> | undefined;
      try {
        modelResult = await gw.run(
          {
            domain: "image",
            actionId,
            specId,
            styleIds: styleIds.length ? styleIds : undefined,
            colorIds: colorIds.length ? colorIds : undefined,
            customPrompt: prompt,
            referenceImage: productPath,
            referenceImages,
            target: (body.target as string | undefined) || undefined,
          },
          { executors: built.executors },
        );
      } catch {
        modelResult = undefined;
      }
      const requestedTarget = String(body.target ?? "").trim();
      const first = (modelResult?.execution as { assets?: { b64?: string; mime?: string; media?: "image" | "video" | "audio" }[] } | undefined)?.assets?.[0];
      // 命中真实模型才算模型出图；mock 或无执行器都退回本机合成
      const fallbackReason =
        requestedTarget && !(modelResult?.ok && first?.b64 && modelResult.executorId && modelResult.executorId !== "mock")
          ? modelResult?.error?.message || `执行器 ${requestedTarget} 未配置密钥或不可用，已回退本机合成`
          : "";
      if (modelResult?.ok && first?.b64 && modelResult.executorId && modelResult.executorId !== "mock") {
        const entry = await st.store.put(Buffer.from(first.b64, "base64"), {
          mime: first.mime ?? "image/png",
          media: "image",
          actionId,
          provider: modelResult.executorId,
          parentId: product.id,
          tags: ["remix"],
          params: { refCode, sourceFile, sourceAssetId, styleIds, colorIds },
          note: `二次创作 · ${remixSource}`,
        });
        const blocked = await chargeFor(request, "/remix", entry.id);
        if (blocked) return blocked;
        return json(200, { ok: true, mode: "model", executorId: modelResult.executorId, galleryId: entry.id, prompt, layout: layout ?? null });
      }

      // 2) 没模型（或只有 mock）时，用本机排版出真图
      const { colors } = await loadArtCatalog();
      const primary = colors.find((c) => c.id === colorIds[0]);
      const accent = colors.find((c) => c.id === colorIds[1]);
      const spec = gw.entries.get("image")?.catalog.specs.get(specId) as { width?: number; height?: number } | undefined;
      const poster = await composeLayoutPoster({
        product: productBuffer,
        sourceImage,
        width: spec?.width ?? 1024,
        height: spec?.height ?? 1024,
        label: layout ? `${layout.code} · ${layout.title}` : sourceImage ? "参考案例 · 换我的产品" : "版式合成",
        title,
        subtitle,
        points,
        primary: primary?.zh ?? "柿子橙",
        accent: accent?.zh ?? "奶油白",
        footer: `立即选购 · ${title}`,
        note: layout ? `${layout.code} · 本机合成` : "本机合成",
      });
      const entry = await st.store.put(poster.buffer, {
        mime: poster.mime,
        media: "image",
        actionId,
        provider: "local-poster",
        parentId: product.id,
        tags: ["remix"],
        params: { refCode, sourceFile, sourceAssetId, styleIds, colorIds, width: poster.width, height: poster.height },
        width: poster.width,
        height: poster.height,
        note: `二次创作 · ${remixSource}`,
      });
      const blocked = await chargeFor(request, "/remix", entry.id);
      if (blocked) return blocked;
      return json(200, { ok: true, mode: "local", executorId: "local-poster", galleryId: entry.id, prompt, layout: layout ?? null });
    }

    /**
     * 图片换光：选一个光型，把已有图片重新打光。
     * 优先走 A-002 图生图（真实执行器才算模型出图）；没有模型时按 mode 回落到
     * 本机近似（方向 + 反差 + 冷暖 + 暗角），并明确标注只是近似。
     */
    if (method === "POST" && pathname === "/relight") {
      const body = await readJson(request);
      const assetId = String(body.assetId ?? "");
      if (!assetId) return json(400, { ok: false, error: "先上传或选择一张图片" });

      const preset = presetById(String(body.presetId ?? "rembrandt"));
      if (!preset) return json(400, { ok: false, error: "未知光型，请从预设里选一个" });

      const mode = body.mode === "model" || body.mode === "local" ? body.mode : "auto";
      const intensity = clampInt(body.intensity, 0, 100, preset.defaultIntensity);
      const warmth = clampInt(body.warmth, -100, 100, preset.defaultWarmth);
      const prompt = buildRelightPrompt(preset, {
        intensity,
        warmth,
        note: String(body.note ?? ""),
      });

      const st = await studio();
      const asset = await st.store.find(assetId);
      if (!asset || !String(asset.mime || "").startsWith("image/")) {
        return json(400, { ok: false, error: "这张资产不是可编辑的位图" });
      }
      const assetBuffer = await st.store.get(asset);
      const sourcePath = join(st.store.dir, asset.path);

      // 1) 图生图模型
      if (mode !== "local") {
        const size = await probeImageSize(assetBuffer).catch(() => ({ width: 0, height: 0 }));
        const specId = specForAspect(size.width || asset.width || 0, size.height || asset.height || 0);
        let modelResult: Awaited<ReturnType<typeof gw.run>> | undefined;
        try {
          modelResult = await gw.run(
            {
              domain: "image",
              actionId: "A-002",
              ...(specId ? { specId } : {}),
              customPrompt: prompt,
              referenceImage: sourcePath,
              target: (body.target as string | undefined) || undefined,
            },
            { executors: built.executors },
          );
        } catch {
          modelResult = undefined;
        }
        const first = (modelResult?.execution as { assets?: { b64?: string; mime?: string; media?: "image" | "video" | "audio" }[] } | undefined)?.assets?.[0];
        if (modelResult?.ok && first?.b64 && modelResult.executorId && modelResult.executorId !== "mock") {
          const entry = await st.store.put(Buffer.from(first.b64, "base64"), {
            mime: first.mime ?? "image/png",
            media: "image",
            actionId: "A-002",
            provider: modelResult.executorId,
            parentId: asset.id,
            tags: ["relight"],
            params: { presetId: preset.id, intensity, warmth },
            note: `换光 · ${preset.name}`,
          });
          const blocked = await chargeFor(request, "/relight", entry.id);
          if (blocked) return blocked;
          return json(200, { ok: true, mode: "model", executorId: modelResult.executorId, galleryId: entry.id, prompt });
        }
        if (mode === "model") {
          const reason =
            modelResult?.error?.message ||
            (modelResult?.errors?.[0]?.message as string | undefined) ||
            "未配置可用的图生图执行器（A-002）";
          return json(422, { ok: false, error: reason, prompt });
        }
      }

      // 2) 本机近似换光：不联网，免费，只做方向 / 反差 / 冷暖 / 暗角
      const out = await relightImage(assetBuffer, {
        light: preset.light,
        intensity: intensity / 100,
        warmth: warmth / 100,
      });
      const entry = await st.store.put(out.buffer, {
        mime: out.mime,
        media: "image",
        actionId: "A-002",
        provider: "local-relight",
        parentId: asset.id,
        tags: ["relight"],
        params: { presetId: preset.id, intensity, warmth },
        width: out.width,
        height: out.height,
        note: `换光 · ${preset.name}`,
      });
      return json(200, {
        ok: true,
        mode: "local",
        executorId: "local-relight",
        galleryId: entry.id,
        prompt,
        warning: "本机近似只调整方向、反差、冷暖与暗角，不生成伦勃朗三角区等面部光型细节；配置图生图模型后可得到精确光型。",
      });
    }

    if (method === "GET" && pathname === "/capabilities") return json(200, { providers: capabilities.toJSON() });

    if (method === "GET" && pathname === "/gallery") {
      const st = await studio();
      // 私有空间：列表里给出的地址现签一小时，避免数据库里那份过期
      const fresh = (list: GalleryEntry[]): GalleryEntry[] => {
        const storage = st.store.storage;
        if (!storage?.private) return list;
        return list.map((e) =>
          e.oss?.status === "ok" && e.oss.key ? { ...e, oss: { ...e.oss, url: storage.urlFor(e.oss.key, 3600) } } : e,
        );
      };
      const id = url.searchParams.get("id");
      if (id) {
        const entry = await st.store.find(id);
        return entry ? json(200, { entry: fresh([entry])[0] }) : json(404, { error: `资产不存在: ${id}` });
      }
      const entries = await st.gallery({
        ...(url.searchParams.get("kind") ? { kind: url.searchParams.get("kind") as "asset" | "canvas" | "snapshot" | "text" | "design" | "deliverable" } : {}),
        ...(url.searchParams.get("media") ? { media: url.searchParams.get("media") as "image" | "video" | "audio" } : {}),
        ...(url.searchParams.get("actionId") ? { actionId: url.searchParams.get("actionId") as string } : {}),
        limit: Number(url.searchParams.get("limit") ?? 40),
      });
      return json(200, { count: entries.length, entries: fresh(entries), stats: await st.stats() });
    }

    if (method === "POST" && pathname === "/gallery") {
      // 浏览器内编辑器导出的 PNG 可能很大（base64 后超过 4MB），这里单独放宽到 32MB
      const body = await readJson(request, 32 * 1024 * 1024);
      const st = await studio();
      const b64 = body.b64 as string | undefined;
      const file = body.path as string | undefined;
      const buffer = b64 ? Buffer.from(b64, "base64") : file ? readFileSync(/* turbopackIgnore: true */ file) : undefined;
      if (!buffer) return json(400, { error: "需要 b64 或 path 之一" });
      const entry = await st.store.put(buffer, {
        kind: body.kind as "asset" | "canvas" | "snapshot" | "text" | undefined,
        mime: (body.mime as string) ?? "image/png",
        media: (body.media as "image" | "video" | "audio") ?? "image",
        actionId: body.actionId as string | undefined,
        provider: body.provider as string | undefined,
        parentId: body.parentId as string | undefined,
        params: body.params as Record<string, unknown> | undefined,
        width: typeof body.width === "number" ? body.width : undefined,
        height: typeof body.height === "number" ? body.height : undefined,
        durationSec: typeof body.durationSec === "number" ? body.durationSec : undefined,
        tags: (body.tags as string[]) ?? ["import"],
        note: body.note as string | undefined,
      });
      return json(200, { entry });
    }

    /* 示例 PSD：服务端即时生成，供 /demo/psd 走导入 → 编辑 → 导出 */
    if (method === "GET" && pathname === "/demo/psd") {
      const { buffer } = await buildDemoPsd();
      return new Response(new Uint8Array(buffer), {
        status: 200,
        headers: {
          "content-type": "image/vnd.adobe.photoshop",
          "content-length": String(buffer.length),
          "content-disposition": 'inline; filename="milktea-demo.psd"',
          "cache-control": "no-store",
          ...CORS,
        },
      });
    }

    /* 设计稿（fabric.js 场景 JSON）：与时间轴用的 kind:"canvas" 隔离，避免 TimelineView 误读 */
    if (method === "POST" && pathname === "/design") {
      const body = await readJson(request, 16 * 1024 * 1024);
      const design = body.design as Record<string, unknown> | undefined;
      if (!design || typeof design !== "object") return json(400, { error: "design 必填" });
      const st = await studio();
      const entry = await st.store.putText(JSON.stringify(design), {
        kind: "design",
        mime: "application/json",
        media: "image",
        tags: ["design"],
        note: (body.note as string | undefined) ?? (design.name as string | undefined) ?? "设计稿",
        width: typeof body.width === "number" ? body.width : undefined,
        height: typeof body.height === "number" ? body.height : undefined,
      });
      return json(200, { entry });
    }

    /* 分层交付：LayerDoc + 浏览器逐层 PNG → PSD / SVG / PNG / manifest / zip */
    if (method === "POST" && pathname === "/design/deliver") {
      const body = await readJson(request, 64 * 1024 * 1024);
      const doc = body.doc as LayerDoc | undefined;
      if (!doc || typeof doc !== "object") return json(400, { error: "doc 必填（LayerDoc）" });

      const decode = (value: unknown): Uint8Array | undefined => {
        if (typeof value !== "string" || !value) return undefined;
        return new Uint8Array(Buffer.from(value, "base64"));
      };

      const rasters: DeliveryRaster[] = Array.isArray(body.rasters)
        ? body.rasters
            .map((item): DeliveryRaster | undefined => {
              const row = item as { layerId?: unknown; pngB64?: unknown; left?: unknown; top?: unknown };
              const data = decode(row.pngB64);
              if (typeof row.layerId !== "string" || !data) return undefined;
              return {
                layerId: row.layerId,
                data,
                ...(typeof row.left === "number" ? { left: row.left } : {}),
                ...(typeof row.top === "number" ? { top: row.top } : {}),
              };
            })
            .filter((item): item is DeliveryRaster => Boolean(item))
        : [];

      const fragments: DeliveryFragment[] = Array.isArray(body.fragments)
        ? body.fragments
            .map((item): DeliveryFragment | undefined => {
              const row = item as { layerId?: unknown; svg?: unknown };
              return typeof row.layerId === "string" && typeof row.svg === "string" ? { layerId: row.layerId, svg: row.svg } : undefined;
            })
            .filter((item): item is DeliveryFragment => Boolean(item))
        : [];

      const formats = Array.isArray(body.formats)
        ? (body.formats.filter((f): f is DeliveryFormat => f === "psd" || f === "svg" || f === "png" || f === "json"))
        : undefined;

      const flat = decode(body.flatPngB64);
      const input: DeliveryInput = {
        doc,
        rasters,
        fragments,
        ...(flat ? { flat } : {}),
        ...(formats?.length ? { formats } : {}),
        ...(typeof body.version === "string" ? { version: body.version } : {}),
        ...(typeof body.name === "string" ? { name: body.name } : {}),
        ...(body.history !== undefined ? { history: body.history } : {}),
      };

      try {
        const st = await studio();
        const { entry, result } = await st.deliver(input, {
          note: typeof body.note === "string" ? body.note : undefined,
          tags: ["design-delivery"],
        });
        return json(200, { entry, manifest: result.manifest });
      } catch (e) {
        if (e instanceof DeliveryError) {
          return json(400, { error: e.message, code: e.code, issues: e.issues });
        }
        throw e;
      }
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

    if (method === "GET" && pathname === "/asset") {
      return sendAsset(url.searchParams.get("id") ?? "", { local: url.searchParams.get("local") === "1" });
    }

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

    if (method === "GET" && pathname === "/library") return buildLibrary(url);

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

    // 对外接口返回的图片直链：/api/assets/<id>，外部程序拿到 url 就能直接展示或下载
    if (method === "GET" && /^\/assets\/[^/]+$/.test(pathname)) {
      const id = decodeURIComponent(pathname.slice("/assets/".length));
      const st = await studio();
      const entry = await st.store.find(id);
      if (!entry) return json(404, { error: "资产不存在" });
      const buf = await st.store.get(entry);
      return new Response(new Uint8Array(buf), {
        status: 200,
        headers: {
          "content-type": entry.mime,
          "content-length": String(buf.length),
          // 同一 id 永远同一份字节，可以放心长缓存
          "cache-control": "public, max-age=31536000, immutable",
          ...CORS,
        },
      });
    }

    if (method === "GET" && pathname === "/favicon.ico") return new Response(null, { status: 204 });

    return json(404, { error: `未知路由 ${method} ${pathname}` });
  } catch (e) {
    return json(500, { error: (e as Error).message });
  }
}
