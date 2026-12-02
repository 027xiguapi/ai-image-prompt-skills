/**
 * 对象存储（OSS）：把画廊里的二进制产物同步到七牛云。
 *
 * 只依赖 node 内置能力（crypto / fs / fetch），不引第三方 SDK：
 *   - 上传凭证用「putPolicy + HMAC-SHA1」自签
 *   - 私有空间用「下载凭证」拼签名 URL
 *   - 对象键按 sha256 前 16 位规约，同一份字节永远落到同一个 key，天然去重
 *
 * 配置优先级：环境变量 > 配置文件里的 storage / oss 段。
 */
import { createHmac, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { MediaType } from "./executors/types.ts";

export type StorageProviderId = "qiniu";

export interface QiniuConfig {
  accessKey: string;
  secretKey: string;
  bucket: string;
  /** CDN / 访问域名，例如 https://img.example.com（不要带结尾斜杠） */
  domain: string;
  /** 存储区域：z0 华东 / z1 华北 / z2 华南 / na0 北美 / as0 东南亚 */
  region?: string;
  /** 覆盖上传入口，例如 https://upload-z2.qiniup.com */
  uploadHost?: string;
  /** 对象键前缀，默认 mediaforge */
  prefix?: string;
  /** 私有空间：出图地址带 e / token 签名参数 */
  private?: boolean;
  timeoutMs?: number;
}

export interface StorageSettings extends QiniuConfig {
  provider?: StorageProviderId;
}

export interface StorageStatus {
  enabled: boolean;
  provider?: StorageProviderId;
  bucket?: string;
  domain?: string;
  prefix?: string;
  private?: boolean;
  region?: string;
  uploadHost?: string;
  /** 配置来自哪里：env / 配置文件路径 / default */
  source: string;
  warnings: string[];
}

export interface UploadResult {
  provider: StorageProviderId;
  key: string;
  url: string;
  bytes: number;
}

export interface UploadOptions {
  key: string;
  mime: string;
}

/** 各区域上传入口（拿不准就 z0 华东） */
export const QINIU_UPLOAD_HOSTS: Record<string, string> = {
  z0: "https://upload.qiniup.com",
  z1: "https://upload-z1.qiniup.com",
  z2: "https://upload-z2.qiniup.com",
  na0: "https://upload-na0.qiniup.com",
  as0: "https://upload-as0.qiniup.com",
  "cn-east-2": "https://upload-cn-east-2.qiniup.com",
};

const EXT_BY_MIME: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "application/json": "json",
};

export function extensionOf(mime: string): string {
  return EXT_BY_MIME[mime.split(";")[0]?.trim().toLowerCase() ?? ""] ?? "bin";
}

/** 只有图片 / 视频 / 音频这类二进制产物才值得同步到对象存储（画布 JSON、OCR 文本留在本地） */
export function isRemoteMedia(mime: string, media?: MediaType): boolean {
  const base = mime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (base.startsWith("image/") || base.startsWith("video/") || base.startsWith("audio/")) return true;
  return media === "video" || media === "audio" ? base !== "application/json" && base !== "text/plain" : false;
}

function urlsafeBase64(input: string | Buffer): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_");
}

function normalizeDomain(domain: string): string {
  const trimmed = domain.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(trimmed)) return `https://${trimmed}`;
  return trimmed;
}

function normalizePrefix(prefix?: string): string {
  return (prefix ?? "mediaforge").replace(/^\/+/, "").replace(/\/+$/, "") || "mediaforge";
}

function sanitizeMedia(media?: MediaType): string {
  return media === "video" || media === "audio" ? media : "image";
}

/** 手写 multipart：不依赖全局 FormData / Blob，Node 与打包环境行为一致 */
function buildMultipart(
  fields: Record<string, string>,
  file: { name: string; type: string; data: Buffer },
): { body: Buffer; contentType: string } {
  const boundary = `----milktea${randomBytes(10).toString("hex")}`;
  const chunks: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`, "utf8"));
  }
  chunks.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`,
      "utf8",
    ),
  );
  chunks.push(file.data);
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`, "utf8"));
  return { body: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` };
}

export class QiniuStorage {
  readonly provider: StorageProviderId = "qiniu";
  readonly bucket: string;
  readonly domain: string;
  readonly prefix: string;
  readonly private: boolean;
  readonly uploadHost: string;
  readonly timeoutMs: number;
  readonly region: string;

  #accessKey: string;
  #secretKey: string;

  constructor(config: QiniuConfig) {
    for (const [field, value] of Object.entries({
      accessKey: config.accessKey,
      secretKey: config.secretKey,
      bucket: config.bucket,
      domain: config.domain,
    })) {
      if (!value) throw new Error(`七牛配置缺少 ${field}`);
    }
    this.#accessKey = config.accessKey.trim();
    this.#secretKey = config.secretKey.trim();
    this.bucket = config.bucket.trim();
    this.domain = normalizeDomain(config.domain);
    this.prefix = normalizePrefix(config.prefix);
    this.private = Boolean(config.private);
    this.region = (config.region ?? "z0").trim();
    this.uploadHost = (config.uploadHost ?? QINIU_UPLOAD_HOSTS[this.region] ?? QINIU_UPLOAD_HOSTS.z0).replace(/\/+$/, "");
    this.timeoutMs = config.timeoutMs ?? 20000;
  }

  /** 对象键：前缀/媒体/年/月/sha 前 16 位.扩展名 —— 同一份字节永远同一个 key */
  keyFor(sha256: string, mime: string, media?: MediaType, when: Date = new Date()): string {
    const ym = `${when.getUTCFullYear()}/${String(when.getUTCMonth() + 1).padStart(2, "0")}`;
    return `${this.prefix}/${sanitizeMedia(media)}/${ym}/${sha256.slice(0, 16)}.${extensionOf(mime)}`;
  }

  /** 不带签名的对象地址 */
  baseUrl(key: string): string {
    return `${this.domain}/${key.replace(/^\/+/, "")}`;
  }

  /** 公开地址；私有空间自动签名（默认 7 天，够前端展示与分享） */
  urlFor(key: string, ttlSec = 7 * 24 * 3600): string {
    const url = this.baseUrl(key);
    return this.private ? this.signUrl(url, ttlSec) : url;
  }

  /** 私有下载凭证：url?e=<过期秒>&token=<ak>:<urlsafeHmacSha1(url?e, sk)> */
  signUrl(url: string, ttlSec = 7 * 24 * 3600): string {
    const parsed = new URL(url);
    const deadline = Math.floor(Date.now() / 1000) + ttlSec;
    const base = `${parsed.origin}${parsed.pathname}?e=${deadline}`;
    const sign = createHmac("sha1", this.#secretKey).update(base).digest();
    return `${base}&token=${this.#accessKey}:${urlsafeBase64(sign)}`;
  }

  /** 上传凭证：ak:urlsafeHmacSha1(encodedPolicy):encodedPolicy */
  uploadToken(key: string, expiresSec = 3600): string {
    const policy = {
      scope: `${this.bucket}:${key}`,
      deadline: Math.floor(Date.now() / 1000) + expiresSec,
      insertOnly: 0,
      returnBody: JSON.stringify({ key: "$(key)", hash: "$(etag)" }),
    };
    const encoded = urlsafeBase64(JSON.stringify(policy));
    const sign = createHmac("sha1", this.#secretKey).update(encoded).digest();
    return `${this.#accessKey}:${urlsafeBase64(sign)}:${encoded}`;
  }

  async upload(buffer: Buffer, opts: UploadOptions): Promise<UploadResult> {
    const mime = opts.mime || "application/octet-stream";
    const form = buildMultipart(
      { token: this.uploadToken(opts.key), key: opts.key },
      { name: opts.key.split("/").pop() ?? "blob", type: mime, data: buffer },
    );
    const res = await fetch(this.uploadHost, {
      method: "POST",
      headers: { "content-type": form.contentType, "content-length": String(form.body.length) },
      body: new Uint8Array(form.body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const text = await res.text();
    let body: { key?: string; hash?: string; error?: string } = {};
    try {
      body = text ? (JSON.parse(text) as typeof body) : {};
    } catch {
      body = {};
    }
    if (!res.ok || body.error) {
      throw new Error(`七牛上传失败 HTTP ${res.status}: ${body.error ?? text.slice(0, 200)}`);
    }
    return {
      provider: this.provider,
      key: body.key ?? opts.key,
      url: this.urlFor(body.key ?? opts.key),
      bytes: buffer.length,
    };
  }
}

/** 读 JSON 配置（milktea.config.json 的 storage / oss 段） */
function readFileSection(path: string, warnings: string[]): Partial<QiniuConfig> | undefined {
  if (!existsSync(/* turbopackIgnore: true */ path)) return undefined;
  try {
    const raw = JSON.parse(readFileSync(/* turbopackIgnore: true */ path, "utf8")) as {
      storage?: Partial<QiniuConfig> & { provider?: string };
      oss?: Partial<QiniuConfig> & { provider?: string };
    };
    const section = raw.storage ?? raw.oss;
    if (!section) return undefined;
    if (section.provider && section.provider !== "qiniu") {
      warnings.push(`不支持的存储服务商: ${section.provider}，目前只实现七牛`);
      return undefined;
    }
    return section;
  } catch (e) {
    warnings.push(`存储配置解析失败: ${(e as Error).message}`);
    return undefined;
  }
}

function envValue(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : undefined;
}

/** 值支持 "env:VAR"，避免把密钥写进配置文件 */
function secretValue(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (value.startsWith("env:")) return envValue(value.slice(4));
  return value;
}

export interface LoadedStorage {
  storage?: QiniuStorage;
  status: StorageStatus;
}

/**
 * 组装存储后端。没配齐（缺 AK/SK/bucket/domain）就返回 undefined，
 * 上层照旧走本地画廊，不会有任何副作用。
 */
export function loadStorage(configPath?: string): LoadedStorage {
  const warnings: string[] = [];
  const env: Partial<QiniuConfig> = {
    accessKey: envValue("QINIU_ACCESS_KEY"),
    secretKey: envValue("QINIU_SECRET_KEY"),
    bucket: envValue("QINIU_BUCKET"),
    domain: envValue("QINIU_DOMAIN"),
    region: envValue("QINIU_REGION"),
    uploadHost: envValue("QINIU_UPLOAD_HOST"),
    prefix: envValue("QINIU_PREFIX"),
    private: envValue("QINIU_PRIVATE") ? /^(1|true|yes|on)$/i.test(envValue("QINIU_PRIVATE") ?? "") : undefined,
    timeoutMs: envValue("QINIU_TIMEOUT_MS") ? Number(envValue("QINIU_TIMEOUT_MS")) : undefined,
  };
  const envReady = Boolean(env.accessKey && env.secretKey && env.bucket && env.domain);
  const candidatePath = configPath ?? process.env.MILKTEA_CONFIG ?? resolve(process.cwd(), "milktea.config.json");
  const file = envReady ? undefined : readFileSection(candidatePath, warnings);
  const merged = envReady
    ? env
    : {
        accessKey: secretValue(file?.accessKey),
        secretKey: secretValue(file?.secretKey),
        bucket: file?.bucket,
        domain: file?.domain,
        region: file?.region ?? env.region,
        uploadHost: file?.uploadHost ?? env.uploadHost,
        prefix: file?.prefix ?? env.prefix,
        private: file?.private ?? env.private,
        timeoutMs: file?.timeoutMs ?? env.timeoutMs,
      };
  const source = envReady ? "env" : file ? candidatePath : "default";

  try {
    const storage = new QiniuStorage(merged as QiniuConfig);
    return {
      storage,
      status: {
        enabled: true,
        provider: "qiniu",
        bucket: storage.bucket,
        domain: storage.domain,
        prefix: storage.prefix,
        private: storage.private,
        region: storage.region,
        uploadHost: storage.uploadHost,
        source,
        warnings,
      },
    };
  } catch {
    if (merged.accessKey || merged.bucket || merged.domain) {
      warnings.push("七牛配置不完整：需要 accessKey / secretKey / bucket / domain 四项");
    }
    return {
      status: { enabled: false, provider: "qiniu", source, warnings },
    };
  }
}

export function describeStorage(storage: QiniuStorage): Record<string, string | boolean> {
  return {
    provider: storage.provider,
    bucket: storage.bucket,
    domain: storage.domain,
    prefix: storage.prefix,
    private: storage.private,
    region: storage.region,
    uploadHost: storage.uploadHost,
  };
}
