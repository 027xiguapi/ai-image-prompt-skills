/**
 * OpenAI 兼容的图片转发接口（/v1）。
 *
 * 设计：
 *   - 外部程序用 `Authorization: Bearer sk-mt-...` 调用，一把密钥绑一个账号，按张扣积分
 *   - 请求/响应形状对齐 OpenAI：/v1/models、/v1/images/generations、/v1/images/edits
 *   - 内部不直连上游，统一走网关 compose + 执行器路由，与站内生成同一条链路、同一套计费
 *   - 只在真实执行器可用时对外提供；只有 mock 时明确报错，不拿假图糊弄调用方
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { authenticateKey } from "./api-keys";
import { auditPrompt, type ModerationSettings } from "./moderation";

export type ImageModel = { id: string; label: string; target: string; aliases?: string[] };

type RunOutcome = {
  ok: boolean;
  executorId?: string;
  error?: { code: string; message: string };
  assets?: Array<{ b64?: string; url?: string; mime?: string }>;
};

export interface OpenAIDeps {
  models: ImageModel[];
  runImage: (sel: { target: string; actionId: string; specId?: string; size?: string; prompt: string; referenceImages?: string[] }) => Promise<RunOutcome>;
  saveAsset: (
    buffer: Buffer,
    mime: string,
    meta: Record<string, unknown>,
  ) => Promise<{ id: string }>;
  charge: (userId: string, cost: number, ref: string) => Promise<boolean>;
  /** 资产 id → 对外可访问的绝对地址 */
  assetUrl: (id: string, request: Request) => string;
  costPerImage: number;
  /** 内容审计（风控中心）：不传视为关闭，保持旧调用方行为不变 */
  moderation?: ModerationSettings;
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type, x-api-key",
  "access-control-allow-methods": "GET,POST,OPTIONS",
};

function reply(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-request-id": `mt_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
      ...CORS,
      ...extra,
    },
  });
}

/** OpenAI 错误体：{"error":{message,type,code,param}} */
function fail(status: number, message: string, type: string, code: string, param?: string): Response {
  return reply(status, { error: { message, type, code, ...(param ? { param } : {}) } });
}

/**
 * 内容审计前置拦截：在解析模型 / 扣费 / 调上游之前执行。
 * 不把命中的具体词回显给调用方，避免对方照着词表做变体绕过。
 */
function auditBlock(prompt: string, deps: OpenAIDeps): Response | null {
  const settings = deps.moderation;
  if (!settings) return null;
  const hit = auditPrompt(prompt, settings);
  if (!hit.blocked) return null;
  return fail(
    settings.statusCode,
    "内容审计拦截：prompt 命中受限关键词，请修改后重试",
    "content_filter",
    "content_audit_blocked",
    "prompt",
  );
}

// ---------------- 流式（SSE） ----------------
// 形状对齐上游文档：event: <name> / data: {type, …}，事件之间空行分隔；
// 文生图前缀 image_generation，编辑前缀 image_edit，后缀 partial_succeeded / partial_failed / completed / error。

type StreamPrefix = "image_generation" | "image_edit";

const SSE_HEADERS = {
  "content-type": "text/event-stream; charset=utf-8",
  "cache-control": "no-cache, no-transform",
  connection: "keep-alive",
  // 反代（nginx）关掉缓冲，否则整段流会被攒到最后一次性吐出来
  "x-accel-buffering": "no",
};

const encoder = new TextEncoder();

function sse(event: string, data: unknown): Uint8Array {
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

const isStream = (v: unknown): boolean => v === true || v === 1 || v === "true" || v === "1";

/** 上游资产 → 本地字节；b64 直接解，url 则下载回来自己持有 */
async function bytesOf(asset: { b64?: string; url?: string; mime?: string }): Promise<{ buffer: Buffer; mime: string }> {
  if (asset.b64) return { buffer: Buffer.from(asset.b64, "base64"), mime: asset.mime ?? "image/png" };
  if (asset.url) return fetchBytes(asset.url);
  throw new Error("上游返回的资产为空");
}

interface StreamOptions {
  prefix: StreamPrefix;
  n: number;
  format: "url" | "b64_json";
  model: string;
  prompt: string;
  request: Request;
  userId: string;
  deps: OpenAIDeps;
  /** 落库用的公共字段（provider 会被实际执行器覆盖） */
  meta: Record<string, unknown>;
  /** 第 i 张的出图任务 */
  run: (i: number) => Promise<RunOutcome>;
  /** 流结束后清理（如临时参考图目录）；流是异步消费的，不能在外面提前删 */
  onDone?: () => Promise<void>;
}

/** 多张图逐张推送：每完成一张就落库、扣费并推一条 partial_succeeded */
function streamImages(opts: StreamOptions): Response {
  const { prefix, n, format, model, prompt, request, userId, deps, meta, run, onDone } = opts;

  let okCount = 0;
  let failCount = 0;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => controller.enqueue(sse(event, data));
      try {
        for (let i = 0; i < n; i++) {
          const outcome = await run(i);
          const asset = outcome.ok ? outcome.assets?.[0] : undefined;
          if (!outcome.ok || !asset) {
            failCount += 1;
            send(`${prefix}.partial_failed`, {
              type: `${prefix}.partial_failed`,
              index: i,
              code: outcome.error?.code ?? "empty_result",
              message: outcome.error?.message ?? "上游返回的资产为空",
            });
            continue;
          }

          let bytes: { buffer: Buffer; mime: string };
          try {
            bytes = await bytesOf(asset);
          } catch (e) {
            failCount += 1;
            send(`${prefix}.partial_failed`, {
              type: `${prefix}.partial_failed`,
              index: i,
              code: "asset_unavailable",
              message: (e as Error).message,
            });
            continue;
          }

          const saved = await deps.saveAsset(bytes.buffer, bytes.mime, {
            ...meta,
            provider: outcome.executorId ?? meta.provider,
            prompt,
            index: i,
            stream: true,
          });
          await deps.charge(userId, deps.costPerImage, saved.id);
          okCount += 1;
          send(`${prefix}.partial_succeeded`, {
            type: `${prefix}.partial_succeeded`,
            index: i,
            // 跟普通响应一致：b64 还是 url 由 response_format 决定
            ...(format === "b64_json"
              ? { b64_json: bytes.buffer.toString("base64") }
              : { url: deps.assetUrl(saved.id, request) }),
            revised_prompt: prompt,
            model,
          });
        }

        send(`${prefix}.completed`, {
          type: `${prefix}.completed`,
          success_count: okCount,
          failed_count: failCount,
          created: Math.floor(Date.now() / 1000),
          model,
        });
        // 一张都没成，再补一个整体失败事件，调用方不必自己拼 completed 判断
        if (okCount === 0) {
          send("error", {
            type: "error",
            code: failCount > 0 ? "generation_failed" : "empty_result",
            message: "本次没有生成出任何图片",
          });
        }
      } catch (e) {
        try {
          send("error", { type: "error", code: "stream_aborted", message: (e as Error).message });
        } catch {
          /* 客户端已断开 */
        }
      } finally {
        try {
          await onDone?.();
        } catch {
          /* 清理失败不影响已推送的结果 */
        }
        try {
          controller.close();
        } catch {
          /* 已关闭 */
        }
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      ...SSE_HEADERS,
      ...CORS,
      "x-request-id": `mt_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
    },
  });
}

const SIZE_TO_SPEC: Array<{ size: string; specId: string }> = [
  { size: "1024x1024", specId: "SP-01" },
  { size: "1024x1536", specId: "SP-02" },
  { size: "1536x1024", specId: "SP-04" },
  { size: "1024x1792", specId: "SP-03" },
  { size: "1080x1920", specId: "SP-03" },
  { size: "1024x1280", specId: "SP-05" },
];

/** 任意 size 落到最接近的内置规格（按宽高比）；`auto` 原样交给上游自己决定 */
export function specForSize(raw: string | undefined): { specId: string; size: string } {
  const size = (raw ?? "").trim().toLowerCase();
  if (size === "auto") return { specId: "SP-01", size: "auto" };
  const exact = SIZE_TO_SPEC.find((s) => s.size === size);
  if (exact) return exact;
  const m = size.match(/^(\d{2,5})\s*x\s*(\d{2,5})$/);
  if (!m) return { specId: "SP-01", size: "1024x1024" };
  const w = Number(m[1]);
  const h = Number(m[2]);
  if (!w || !h) return { specId: "SP-01", size: "1024x1024" };
  const ratio = w / h;
  const table: Array<[string, number]> = [
    ["SP-01", 1],
    ["SP-02", 0.75],
    ["SP-05", 0.8],
    ["SP-03", 0.5625],
    ["SP-04", 1.7778],
  ];
  const best = table.map(([id, r]) => ({ id, d: Math.abs(Math.log(ratio / r)) })).sort((a, b) => a.d - b.d)[0];
  return { specId: best.id, size: `${w}x${h}` };
}

/** 常见 OpenAI 模型名 → 平台执行器；没命中就当执行器 id 用 */
const MODEL_ALIASES = ["gpt-image-1", "dall-e-3", "dall-e-2", "image-1", "default"];

/** 只留字母数字再比，兼容 MiniMax-H3-Image / minimax_h3_image 这类写法差异 */
const squash = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, "");

function resolveModel(name: string | undefined, deps: OpenAIDeps): ImageModel | undefined {
  const wanted = (name ?? "").trim();
  const lower = wanted.toLowerCase();
  const hit = squash(lower);
  const direct = deps.models.find(
    (m) => m.id.toLowerCase() === lower || squash(m.id) === hit || (m.aliases ?? []).some((a) => a.toLowerCase() === lower || squash(a) === hit),
  );
  if (direct) return direct;
  if (!wanted || MODEL_ALIASES.includes(lower)) return deps.models[0];
  // 允许带供应商前缀的写法，如 openai:gpt-image-1
  const tail = lower.split("/").pop() ?? lower;
  const byTail = deps.models.find((m) => m.id.toLowerCase() === tail || squash(m.id) === squash(tail));
  if (byTail) return byTail;
  if (MODEL_ALIASES.includes(tail)) return deps.models[0];
  return undefined;
}

// ---------------- 限流（单进程内存桶，够挡住脚本刷接口） ----------------
const WINDOW_MS = 60_000;
const LIMIT_PER_WINDOW = 30;
const hits = new Map<string, number[]>();

function rateLimited(keyId: string): boolean {
  const now = Date.now();
  const list = (hits.get(keyId) ?? []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= LIMIT_PER_WINDOW) {
    hits.set(keyId, list);
    return true;
  }
  list.push(now);
  hits.set(keyId, list);
  if (hits.size > 5000) hits.clear(); // 防内存膨胀
  return false;
}

async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  const text = (await request.text()).trim();
  if (!text) return {};
  if (text.length > 8 * 1024 * 1024) throw new Error("请求体过大");
  return JSON.parse(text) as Record<string, unknown>;
}

async function readAuth(request: Request): Promise<string | undefined> {
  const header = request.headers.get("authorization") ?? "";
  if (header.toLowerCase().startsWith("bearer ")) return header.slice(7).trim();
  return request.headers.get("x-api-key")?.trim() || undefined;
}

/** 上游有时回 URL 而不是 b64，统一变成本地字节，保证我们自己能长期持有 */
async function fetchBytes(url: string): Promise<{ buffer: Buffer; mime: string }> {
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`下载上游图片失败 HTTP ${res.status}`);
  const mime = res.headers.get("content-type")?.split(";")[0] ?? "image/png";
  return { buffer: Buffer.from(await res.arrayBuffer()), mime };
}

const MIME_EXT: Record<string, string> = { "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp" };

/** 读取 multipart 里的图片，落成临时文件交给执行器 */
async function collectEditFiles(form: FormData): Promise<{ files: Array<{ path: string; mime: string }>; dir: string }> {
  const dir = await mkdtemp(join(tmpdir(), "mt-api-"));
  const files: Array<{ path: string; mime: string }> = [];
  const candidates = [...form.getAll("image"), ...form.getAll("image[]")];
  for (const item of candidates) {
    if (!(item instanceof Blob)) continue;
    if (item.size > 20 * 1024 * 1024) throw new Error("单张参考图不能超过 20MB");
    const mime = item.type || "image/png";
    const path = join(dir, `ref-${files.length}${MIME_EXT[mime] ?? ".png"}`);
    await writeFile(path, Buffer.from(await item.arrayBuffer()));
    files.push({ path, mime });
  }
  return { files, dir };
}

const MAX_REFS = 16;
const MAX_REF_BYTES = 30 * 1024 * 1024;

/** JSON 形状的参考图（MiniMax：images: [{ image_url }]）落成临时文件 */
async function collectJsonEditFiles(body: Record<string, unknown>): Promise<{ files: Array<{ path: string; mime: string }>; dir: string }> {
  const list: unknown[] = [];
  const imgs = body.images;
  if (Array.isArray(imgs)) list.push(...imgs);
  else if (typeof imgs === "string") list.push(imgs);
  for (const key of ["image", "image_url", "image_urls"]) {
    const v = body[key];
    if (typeof v === "string") list.push(v);
    else if (Array.isArray(v)) list.push(...v);
  }

  const dir = await mkdtemp(join(tmpdir(), "mt-api-"));
  const files: Array<{ path: string; mime: string }> = [];
  try {
    for (const item of list) {
      let src = "";
      if (typeof item === "string") src = item.trim();
      else if (item && typeof item === "object") {
        const o = item as Record<string, unknown>;
        src = String(o.image_url ?? o.url ?? o.image ?? "").trim();
      }
      if (!src) continue;
      if (files.length >= MAX_REFS) throw new Error(`参考图最多 ${MAX_REFS} 张`);

      let buffer: Buffer;
      let mime: string;
      const inline = src.match(/^data:(image\/[\w.+-]+);base64,(.+)$/is);
      if (inline) {
        mime = inline[1].toLowerCase();
        buffer = Buffer.from(inline[2], "base64");
      } else if (/^https?:\/\//i.test(src)) {
        const got = await fetchBytes(src);
        mime = (got.mime || "image/png").toLowerCase();
        buffer = got.buffer;
      } else {
        throw new Error("参考图只支持 http(s) 链接或 data:image/...;base64 内联数据");
      }
      if (!mime.startsWith("image/")) throw new Error(`参考图不是图片类型：${mime}`);
      if (buffer.length > MAX_REF_BYTES) throw new Error("单张参考图不能超过 30MB");
      const path = join(dir, `ref-${files.length}${MIME_EXT[mime] ?? ".png"}`);
      await writeFile(path, buffer);
      files.push({ path, mime });
    }
    return { files, dir };
  } catch (e) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    throw e;
  }
}

async function handleGenerate(request: Request, deps: OpenAIDeps, keyId: string, userId: string, balance: number): Promise<Response> {
  const body = await readJsonBody(request);
  const prompt = String(body.prompt ?? "").trim();
  if (!prompt) return fail(400, "prompt 不能为空", "invalid_request_error", "missing_prompt", "prompt");
  if (prompt.length > 4000) return fail(400, "prompt 最长 4000 字", "invalid_request_error", "prompt_too_long", "prompt");

  // 风控中心：前置拦截，命中直接 403，不进入模型解析与计费
  const blocked = auditBlock(prompt, deps);
  if (blocked) return blocked;

  const resolved = resolveModel(body.model as string | undefined, deps);
  if (!resolved) {
    return fail(
      400,
      `未知模型 ${String(body.model ?? "")}；可用：${deps.models.map((m) => m.id).join(", ") || "（当前没有配置真实图像执行器）"}`,
      "invalid_request_error",
      "model_not_found",
      "model",
    );
  }

  const n = Math.min(Math.max(Math.trunc(Number(body.n ?? 1)) || 1, 1), 4);
  const { specId, size } = specForSize(body.size as string | undefined);
  const format = String(body.response_format ?? "url") === "b64_json" ? "b64_json" : "url";
  const cost = deps.costPerImage * n;
  if (balance < cost) {
    return fail(
      402,
      `积分不足：本次需要 ${cost} 积分，当前余额 ${balance}`,
      "insufficient_quota",
      "insufficient_credits",
    );
  }

  const requestedModel = String(body.model ?? "").trim() || resolved.id;

  // stream: true → 逐张推 SSE（image_generation.partial_succeeded / completed …）
  if (isStream(body.stream)) {
    return streamImages({
      prefix: "image_generation",
      n,
      format,
      model: requestedModel,
      prompt,
      request,
      userId,
      deps,
      meta: { model: resolved.id, size, specId, source: "openai-api", keyId, target: resolved.target },
      run: () => deps.runImage({ target: resolved.target, actionId: "A-001", specId, size, prompt }),
    });
  }

  const data: Array<Record<string, unknown>> = [];
  for (let i = 0; i < n; i++) {
    const outcome = await deps.runImage({ target: resolved.target, actionId: "A-001", specId, size, prompt });
    if (!outcome.ok) {
      if (!data.length) {
        const message = outcome.error?.message ?? "生成失败";
        // 有的模型只挂图生图动作，纯文生图会被 compose 拦下，按参数错误回更清楚
        if (/参考图/.test(message)) return fail(400, `${message}；该模型请改用 /v1/images/edits 并上传 image`, "invalid_request_error", "image_required");
        const code = outcome.error?.code === "MISSING_SECRET" ? "upstream_unavailable" : "generation_failed";
        const status = outcome.error?.code === "MISSING_SECRET" ? 503 : 502;
        return fail(status, message, "api_error", code);
      }
      break;
    }
    const asset = outcome.assets?.[0];
    if (!asset) return fail(502, "上游没有返回图片", "api_error", "empty_result");

    let buffer: Buffer;
    let mime: string;
    if (asset.b64) {
      buffer = Buffer.from(asset.b64, "base64");
      mime = asset.mime ?? "image/png";
    } else if (asset.url) {
      const got = await fetchBytes(asset.url);
      buffer = got.buffer;
      mime = got.mime;
    } else {
      return fail(502, "上游返回的资产为空", "api_error", "empty_result");
    }

    const saved = await deps.saveAsset(buffer, mime, {
      provider: outcome.executorId ?? resolved.target,
      prompt,
      model: resolved.id,
      size,
      specId,
      source: "openai-api",
      keyId,
      userId,
    });
    await deps.charge(userId, deps.costPerImage, saved.id);

    data.push(
      format === "b64_json"
        ? { b64_json: buffer.toString("base64"), revised_prompt: prompt }
        : { url: deps.assetUrl(saved.id, request), revised_prompt: prompt },
    );
  }

  // 回显调用方传入的模型名（MiniMax-H3-Image 这类别名），对齐上游响应形状
  return reply(200, { created: Math.floor(Date.now() / 1000), data, model: requestedModel });
} 
async function handleEdit(request: Request, deps: OpenAIDeps, keyId: string, userId: string, balance: number): Promise<Response> {
  // 两种形状都收：OpenAI 的 multipart（image 文件）与 MiniMax 的 JSON（images: [{ image_url }]）
  const isMultipart = (request.headers.get("content-type") ?? "").toLowerCase().includes("multipart/form-data");

  let prompt = "";
  let modelName: string | undefined;
  let sizeRaw: string | undefined;
  let n = 1;
  let format: "url" | "b64_json" = "url";
  let stream = false;
  let files: Array<{ path: string; mime: string }> = [];
  let dir = "";

  if (isMultipart) {
    let form: FormData;
    try {
      form = await request.formData();
    } catch (e) {
      return fail(400, `multipart 解析失败：${(e as Error).message ?? e}`, "invalid_request_error", "bad_form");
    }
    prompt = String(form.get("prompt") ?? "").trim();
    // 风控中心：读完 prompt 立刻拦截，不再下载参考图
    const blocked = auditBlock(prompt, deps);
    if (blocked) return blocked;
    modelName = String(form.get("model") ?? "") || undefined;
    sizeRaw = String(form.get("size") ?? "") || undefined;
    n = Math.min(Math.max(Math.trunc(Number(form.get("n") ?? 1)) || 1, 1), 4);
    format = String(form.get("response_format") ?? "url") === "b64_json" ? "b64_json" : "url";
    stream = isStream(form.get("stream"));
    const got = await collectEditFiles(form);
    files = got.files;
    dir = got.dir;
  } else {
    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(request);
    } catch (e) {
      return fail(
        400,
        `图生图请求体需要用 JSON 或 multipart/form-data（解析失败：${(e as Error).message ?? e}）`,
        "invalid_request_error",
        "bad_form",
      );
    }
    prompt = String(body.prompt ?? "").trim();
    modelName = typeof body.model === "string" ? body.model : undefined;
    sizeRaw = typeof body.size === "string" ? body.size : undefined;
    n = Math.min(Math.max(Math.trunc(Number(body.n ?? 1)) || 1, 1), 4);
    format = String(body.response_format ?? "url") === "b64_json" ? "b64_json" : "url";
    stream = isStream(body.stream);
    // 风控中心：prompt 先过审计，命中就不去下载参考图
    const blocked = auditBlock(prompt, deps);
    if (blocked) return blocked;
    try {
      const got = await collectJsonEditFiles(body);
      files = got.files;
      dir = got.dir;
    } catch (e) {
      return fail(400, (e as Error).message || "参考图读取失败", "invalid_request_error", "bad_image");
    }
  }

  try {
    if (!prompt) return fail(400, "prompt 不能为空", "invalid_request_error", "missing_prompt", "prompt");
    if (prompt.length > 4000) return fail(400, "prompt 最长 4000 字", "invalid_request_error", "prompt_too_long", "prompt");

    const resolved = resolveModel(modelName, deps);
    if (!resolved) {
      return fail(
        400,
        `未知模型 ${String(modelName ?? "")}；可用：${deps.models.map((m) => m.id).join(", ") || "（当前没有配置真实图像执行器）"}`,
        "invalid_request_error",
        "model_not_found",
        "model",
      );
    }
    if (!files.length) {
      return fail(
        400,
        "缺少参考图：multipart 用 image 文件，JSON 用 images: [{ \"image_url\": \"https://…\" }]",
        "invalid_request_error",
        "missing_image",
        "image",
      );
    }

    const { specId, size } = specForSize(sizeRaw);
    const cost = deps.costPerImage * n;
    if (balance < cost) {
      return fail(402, `积分不足：本次需要 ${cost} 积分，当前余额 ${balance}`, "insufficient_quota", "insufficient_credits");
    }

    // stream: true → 逐张推 SSE（image_edit.partial_succeeded / completed …）
    if (stream) {
      const editOnce = () =>
        deps.runImage({
          target: resolved.target,
          actionId: "A-002",
          specId,
          size,
          prompt,
          referenceImages: files.map((f) => f.path),
        });
      // 临时参考图要活到流结束：交给流自己清理，别让外层 finally 立刻删
      const tmpDir = dir;
      dir = "";
      return streamImages({
        prefix: "image_edit",
        n,
        format,
        model: String(modelName ?? "").trim() || resolved.id,
        prompt,
        request,
        userId,
        deps,
        meta: {
          model: resolved.id,
          size,
          specId,
          source: "openai-api",
          keyId,
          target: resolved.target,
          mode: "edit",
          referenceCount: files.length,
        },
        run: async () => {
          const outcome = await editOnce();
          return outcome;
        },
        onDone: tmpDir ? () => rm(tmpDir, { recursive: true, force: true }) : undefined,
      });
    }

    const data: Array<Record<string, unknown>> = [];
    for (let i = 0; i < n; i++) {
      const outcome = await deps.runImage({
        target: resolved.target,
        actionId: "A-002",
        specId,
        size,
        prompt,
        referenceImages: files.map((f) => f.path),
      });
      if (!outcome.ok) {
        if (!data.length) {
          const missing = outcome.error?.code === "MISSING_SECRET";
          return fail(missing ? 503 : 502, outcome.error?.message ?? "生成失败", "api_error", missing ? "upstream_unavailable" : "generation_failed");
        }
        break;
      }
      const asset = outcome.assets?.[0];
      if (!asset) return fail(502, "上游没有返回图片", "api_error", "empty_result");

      let buffer: Buffer;
      let mime: string;
      if (asset.b64) {
        buffer = Buffer.from(asset.b64, "base64");
        mime = asset.mime ?? "image/png";
      } else if (asset.url) {
        const got = await fetchBytes(asset.url);
        buffer = got.buffer;
        mime = got.mime;
      } else {
        return fail(502, "上游返回的资产为空", "api_error", "empty_result");
      }

      const saved = await deps.saveAsset(buffer, mime, {
        provider: outcome.executorId ?? resolved.target,
        prompt,
        model: resolved.id,
        size,
        specId,
        source: "openai-api",
        keyId,
        userId,
        mode: "edit",
        referenceCount: files.length,
      });
      await deps.charge(userId, deps.costPerImage, saved.id);
      data.push(
        format === "b64_json"
          ? { b64_json: buffer.toString("base64"), revised_prompt: prompt }
          : { url: deps.assetUrl(saved.id, request), revised_prompt: prompt },
      );
    }

    const requestedEditModel = String(modelName ?? "").trim() || resolved.id;
    return reply(200, { created: Math.floor(Date.now() / 1000), data, model: requestedEditModel });
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}


/** 返回 undefined 表示这条路径不归 /v1 处理 */
export async function handleOpenAI(
  request: Request,
  pathname: string,
  method: string,
  deps: OpenAIDeps,
): Promise<Response | undefined> {
  if (!/\/v1(\/|$)/.test(pathname)) return undefined;
  const sub = pathname.slice(pathname.indexOf("/v1") + 3) || "/";

  if (method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

  if (sub === "/models" || sub === "/models/") {
    if (method !== "GET") return fail(405, "只支持 GET", "invalid_request_error", "method_not_allowed");
    return reply(200, {
      object: "list",
      data: deps.models.map((m) => ({
        id: m.id,
        object: "model",
        created: 0,
        owned_by: "milktea",
        label: m.label,
        capabilities: ["image.generations", "image.edits"],
      })),
    });
  }

  if (sub.startsWith("/models/")) {
    if (method !== "GET") return fail(405, "只支持 GET", "invalid_request_error", "method_not_allowed");
    const id = decodeURIComponent(sub.slice("/models/".length));
    const m = resolveModel(id, deps);
    if (!m) return fail(404, `模型 ${id} 不存在`, "invalid_request_error", "model_not_found");
    return reply(200, { id: m.id, object: "model", created: 0, owned_by: "milktea", label: m.label });
  }

  if (sub === "/images/generations" || sub === "/images/edits" || sub.startsWith("/images/")) {
    if (sub === "/images/variations") {
      return fail(400, "暂不支持 variations，请改用 /v1/images/edits", "invalid_request_error", "unsupported_endpoint");
    }
    if (method !== "POST") return fail(405, "只支持 POST", "invalid_request_error", "method_not_allowed");

    const secret = await readAuth(request);
    if (!secret) {
      return fail(401, "缺少 Authorization: Bearer sk-mt-...", "invalid_request_error", "missing_api_key");
    }

    let auth;
    try {
      auth = await authenticateKey(secret);
    } catch (e) {
      return fail(503, `密钥校验失败：${(e as Error).message}`, "api_error", "auth_unavailable");
    }
    if (!auth) return fail(401, "API 密钥无效、已吊销或账号已停用", "invalid_request_error", "invalid_api_key");

    if (rateLimited(auth.keyId)) {
      return fail(429, `调用太频繁：每分钟最多 ${LIMIT_PER_WINDOW} 次`, "rate_limit_error", "rate_limit_exceeded");
    }

    if (!deps.models.length) {
      return fail(
        503,
        "平台还没有配置可用的图像执行器：请在 milktea.config.json 里配置 minimax / gemini 等上游并重启服务",
        "api_error",
        "upstream_unavailable",
      );
    }

    try {
      if (sub === "/images/generations") return await handleGenerate(request, deps, auth.keyId, auth.userId, auth.balance);
      return await handleEdit(request, deps, auth.keyId, auth.userId, auth.balance);
    } catch (e) {
      const message = e instanceof SyntaxError ? "请求体不是合法 JSON" : (e as Error).message ?? String(e);
      return fail(400, message, "invalid_request_error", "bad_request");
    }
  }

  return fail(404, `未知接口 ${method} ${pathname}`, "invalid_request_error", "unknown_endpoint");
}
