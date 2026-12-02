/**
 * HttpExecutor：任意 HTTP 媒体接口。
 *
 * flavor：
 *   - openai-images：/images/generations 与 /images/edits（仅图片）
 *   - generic：POST 整个 payload，解析 images / videos / audios / output 字段
 *
 * 所有映射走配置，不写死在代码里；换供应商不需要改框架。
 */
import { readFile } from "node:fs/promises";
import type { Domain, ModelPayload } from "../types.ts";
import type { ExecutionResult, MediaExecutor, GeneratedAsset, MediaType } from "./types.ts";
import { ExecutorError } from "./types.ts";

export interface HttpExecutorConfig {
  id?: string;
  /** 只承载这些目标 */
  targets?: string[];
  /** 只承载这些媒体 */
  media?: Domain[];
  baseUrl: string;
  apiKey?: string;
  model?: string;
  flavor?: "openai-images" | "generic";
  path?: string;
  timeoutMs?: number;
  headers?: Record<string, string>;
  extra?: Record<string, unknown>;
}

function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

async function requestJson(url: string, body: unknown, headers: Record<string, string>, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: signal ?? AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (!res.ok) throw new ExecutorError("HTTP_STATUS", `HTTP ${res.status}: ${text.slice(0, 300)}`);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ExecutorError("BAD_RESPONSE", `响应不是 JSON: ${text.slice(0, 200)}`);
  }
}

function mediaOf(domain: Domain): MediaType {
  return domain === "image" ? "image" : domain === "video" ? "video" : "audio";
}

/** 参考图按扩展名给 MIME，转 data URI 交给上游（MiniMax 的 images[].image_url 认这种形态） */
function mimeOfPath(path: string): string {
  const ext = path.toLowerCase().split(".").pop() ?? "";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "webp") return "image/webp";
  if (ext === "heic" || ext === "heif") return "image/heic";
  return "image/png";
}

async function toDataUri(path: string): Promise<string> {
  const buf = await readFile(path);
  return `data:${mimeOfPath(path)};base64,${buf.toString("base64")}`;
}

function toAssets(data: unknown, media: MediaType): GeneratedAsset[] {
  if (!data || typeof data !== "object") return [];
  const record = data as Record<string, unknown>;

  if (Array.isArray(record.data)) {
    return (record.data as Array<Record<string, unknown>>)
      .map((item) => {
        if (typeof item.b64_json === "string") return { media, b64: item.b64_json, mime: media === "image" ? "image/png" : undefined } as GeneratedAsset;
        if (typeof item.url === "string") return { media, url: item.url } as GeneratedAsset;
        return undefined;
      })
      .filter((x): x is GeneratedAsset => Boolean(x));
  }

  for (const key of ["images", "videos", "audios", "output", "results"]) {
    const list = record[key];
    if (!Array.isArray(list)) continue;
    const assets = list
      .map((item) => {
        if (typeof item === "string") return { media, url: item } as GeneratedAsset;
        if (item && typeof item === "object") {
          const o = item as Record<string, unknown>;
          if (typeof o.url === "string") return { media, url: o.url } as GeneratedAsset;
          if (typeof o.b64 === "string" || typeof o.b64_json === "string") {
            return { media, b64: String(o.b64 ?? o.b64_json) } as GeneratedAsset;
          }
          if (typeof o.text === "string") return { media, text: o.text } as GeneratedAsset;
        }
        return undefined;
      })
      .filter((x): x is GeneratedAsset => Boolean(x));
    if (assets.length > 0) return assets;
  }

  return [];
}

export class HttpExecutor implements MediaExecutor {
  id: string;
  private config: HttpExecutorConfig;

  constructor(config: HttpExecutorConfig) {
    if (!config.baseUrl) throw new ExecutorError("BAD_CONFIG", "HttpExecutor 需要 baseUrl");
    this.config = config;
    this.id = config.id ?? "http";
  }

  accepts(domain: Domain, target: string): boolean {
    if (this.config.media && !this.config.media.includes(domain)) return false;
    if (this.config.targets && !this.config.targets.includes(target)) return false;
    if (this.config.flavor === "openai-images" && domain !== "image") return false;
    return true;
  }

  async execute(payload: ModelPayload, ctx: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<ExecutionResult> {
    const started = Date.now();
    const timeoutMs = ctx.timeoutMs ?? this.config.timeoutMs ?? 120_000;
    const headers: Record<string, string> = { ...(this.config.headers ?? {}) };
    if (this.config.apiKey) headers.authorization = `Bearer ${this.config.apiKey}`;

    const flavor = this.config.flavor ?? "openai-images";
    const media = mediaOf(payload.domain);

    let url: string;
    let body: Record<string, unknown>;

    if (flavor === "openai-images" && payload.domain === "image") {
      const assets = payload.assets ?? {};
      const refList = assets.referenceImages;
      const refs: string[] = Array.isArray(refList) && refList.length > 0
        ? (refList as string[])
        : typeof assets.referenceImage === "string"
          ? [assets.referenceImage as string]
          : [];
      const hasRef = refs.length > 0;
      url = joinUrl(this.config.baseUrl, hasRef ? "images/edits" : "images/generations");
      const size =
        String((payload.params as Record<string, unknown>).size ?? "") ||
        `${Number(payload.params.width ?? 1024)}x${Number(payload.params.height ?? 1024)}`;
      // 上游图生图的参考图走 images: [{ image_url }]，本地文件转成 data URI 一起发
      const images = await Promise.all(refs.map(async (path) => ({ image_url: await toDataUri(path) })));
      body = {
        model: this.config.model,
        prompt: payload.positive,
        size,
        n: 1,
        response_format: "b64_json",
        ...(hasRef ? { images } : {}),
        ...(this.config.extra ?? {}),
      };
      if (payload.negative) body.negative_prompt = payload.negative;
    } else {
      url = this.config.path ? joinUrl(this.config.baseUrl, this.config.path) : this.config.baseUrl.replace(/\/+$/, "");
      body = {
        domain: payload.domain,
        prompt: payload.positive,
        negative_prompt: payload.negative,
        assets: payload.assets,
        params: payload.params,
        meta: payload.meta,
        model: this.config.model,
        ...(this.config.extra ?? {}),
      };
    }

    const data = await requestJson(url, body, headers, timeoutMs, ctx.signal);
    const assets = toAssets(data, media);
    if (assets.length === 0) throw new ExecutorError("NO_ASSET", "响应里没有找到图片 / 视频 / 音频字段");

    return { executor: this.id, assets, latencyMs: Date.now() - started, raw: data };
  }
}
