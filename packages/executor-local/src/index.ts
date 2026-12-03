/**
 * 本地图像工具执行器：不联网、不花钱，纯本机处理。
 *
 * 承载的 target 只有一个：`local`。动作按 `params.task` 分流：
 *   compress  压缩（质量 / 格式可调）
 *   resize    改尺寸（按 spec 的宽高，fit 可调）
 *   format    转格式（jpeg / png / webp / avif）
 *   upscale   放大（lanczos3 重采样，倍数可调）
 *   edit      按目标比例裁切 + 亮度饱和度微调
 *   cutout    去背景（有 ML 库就用 ML，没有就按边缘连通区域抠纯色底）
 *   ocr       文字识别（tesseract，中英文）
 *
 * 执行器不认识编号，也不做规则判定：它只把 payload 变成文件。
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import type { Sharp } from "sharp";
import type { Domain, ModelPayload, EditOp, Issue } from "@milktea/kernel";
import { ExecutorError, validateOp } from "@milktea/kernel";
import type { ExecuteContext, ExecutionResult, MediaExecutor, GeneratedAsset } from "@milktea/kernel";

const SUPPORTED_TARGETS = new Set(["local"]);
const SUPPORTED_FORMATS = new Set(["jpeg", "jpg", "png", "webp", "avif"]);

export function clampQuality(value: unknown, fallback = 80): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(100, Math.max(1, Math.round(n)));
}

export function normalizeFormat(value: unknown, fallback = "jpeg"): string {
  const raw = String(value ?? "").toLowerCase().replace(/^\./, "");
  if (raw === "jpg") return "jpeg";
  return SUPPORTED_FORMATS.has(raw) ? (raw === "jpg" ? "jpeg" : raw) : fallback;
}

function mimeOf(format: string): string {
  switch (format) {
    case "jpeg":
      return "image/jpeg";
    case "webp":
      return "image/webp";
    case "avif":
      return "image/avif";
    default:
      return "image/png";
  }
}

async function loadSource(payload: ModelPayload): Promise<{ buffer: Buffer; origin: string }> {
  const rawRef = payload.assets?.referenceImage ?? payload.params.input ?? payload.params.image;
  const ref = typeof rawRef === "string" ? rawRef : undefined;
  if (!ref) throw new ExecutorError("NO_ASSET", "缺少源图：用 --ref 给本地路径或 http(s) URL");
  if (/^https?:\/\//i.test(ref)) {
    const response = await fetch(ref);
    if (!response.ok) throw new ExecutorError("HTTP_STATUS", `下载源图失败: ${response.status}`);
    return { buffer: Buffer.from(await response.arrayBuffer()), origin: ref };
  }
  const path = isAbsolute(ref) ? ref : resolve(/* turbopackIgnore: true */ process.cwd(), ref);
  if (!existsSync(path)) throw new ExecutorError("NO_ASSET", `源图不存在: ${path}`);
  return { buffer: await readFile(path), origin: path };
}

function serialize(format: string, pipeline: Sharp, quality: number): Sharp {
  switch (format) {
    case "jpeg":
      return pipeline.jpeg({ quality, mozjpeg: true });
    case "webp":
      return pipeline.webp({ quality });
    case "avif":
      return pipeline.avif({ quality });
    default:
      // PNG 用最高压缩 + 调色板量化，体积能明显变小且不改观感
      return pipeline.png({ compressionLevel: 9, palette: true, quality });
  }
}

/** 按目标尺寸做等比缩放；fit=cover 时裁切填满，inside 时整体缩进 */
function fitOption(value: unknown): "inside" | "contain" | "fill" | "outside" | "cover" {
  return value === "inside" || value === "contain" || value === "fill" || value === "outside" || value === "cover"
    ? value
    : "cover";
}

/**
 * 纯色 / 近纯色背景抠图：从四条边做连通区域泛洪，命中的像素置透明。
 * 对白底商品图、头像、贴纸有效；复杂照片会留下大量前景，此时返回的 removedRatio 会很低。
 */
async function removeUniformBackground(
  input: Buffer,
  tolerance: number,
): Promise<{ buffer: Buffer; width: number; height: number; removedRatio: number }> {
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const width = info.width;
  const height = info.height;
  const channels = info.channels;
  const total = width * height;

  // 取四角 3×3 的平均色作为背景种子
  const probe = [0, width - 3, (height - 3) * width, (height - 3) * width + width - 3];
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let count = 0;
  for (const base of probe) {
    for (let dy = 0; dy < 3; dy++) {
      for (let dx = 0; dx < 3; dx++) {
        const idx = (base + dy * width + dx) * channels;
        if (idx + 2 >= data.length) continue;
        sr += data[idx];
        sg += data[idx + 1];
        sb += data[idx + 2];
        count++;
      }
    }
  }
  if (count === 0) return { buffer: input, width, height, removedRatio: 0 };
  const seed = [sr / count, sg / count, sb / count];

  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  const near = (idx: number): boolean => {
    const p = idx * channels;
    const alpha = data[p + 3];
    if (alpha === 0) return true;
    const dr = data[p] - seed[0];
    const dg = data[p + 1] - seed[1];
    const db = data[p + 2] - seed[2];
    return Math.sqrt(dr * dr + dg * dg + db * db) <= tolerance;
  };
  const push = (idx: number): void => {
    if (visited[idx]) return;
    if (!near(idx)) return;
    visited[idx] = 1;
    queue[tail++] = idx;
  };

  for (let x = 0; x < width; x++) {
    push(x);
    push((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    push(y * width);
    push(y * width + width - 1);
  }

  let removed = 0;
  while (head < tail) {
    const idx = queue[head++];
    removed++;
    data[idx * channels + 3] = 0;
    const x = idx % width;
    const y = (idx - x) / width;
    if (x > 0) push(idx - 1);
    if (x + 1 < width) push(idx + 1);
    if (y > 0) push(idx - width);
    if (y + 1 < height) push(idx + width);
  }

  const buffer = await sharp(data, { raw: { width, height, channels: 4 } }).png().toBuffer();
  return { buffer, width, height, removedRatio: removed / total };
}

/** 优先用 ML 抠图（若宿主自己装了），否则回落到纯色背景泛洪 */
async function cutout(input: Buffer, tolerance: number): Promise<{ buffer: Buffer; method: string; removedRatio?: number }> {
  try {
    // 可选依赖：没装就退回泛洪抠图；webpackIgnore 让打包器别去解析它
    const mod = (await import(/* webpackIgnore: true */ "@imgly/background-removal-node" as string)) as {
      removeBackground?: (input: Uint8Array | Blob) => Promise<Blob>;
    };
    if (typeof mod.removeBackground === "function") {
      const blob = await mod.removeBackground(new Uint8Array(input));
      return { buffer: Buffer.from(await blob.arrayBuffer()), method: "imgly-ml" };
    }
  } catch {
    // 没有装 ML 库就静默回落，这是预期路径，不是错误
  }
  const result = await removeUniformBackground(input, tolerance);
  return { buffer: result.buffer, method: "flood-fill", removedRatio: result.removedRatio };
}

/** 单步原子编辑：每一步都落成 PNG，保证多次操作结果可复现 */
async function applyOne(input: Buffer, op: EditOp): Promise<Buffer> {
  switch (op.op) {
    case "crop":
      return sharp(input).extract({ left: op.x, top: op.y, width: op.width, height: op.height }).png().toBuffer();
    case "resize":
      return sharp(input).resize({ width: op.width, height: op.height, fit: "fill" }).png().toBuffer();
    case "grade":
      return sharp(input)
        .modulate({
          brightness: op.brightness ?? 1,
          saturation: op.saturation ?? 1,
          ...(op.gamma ? { gamma: op.gamma } : {}),
        })
        .png()
        .toBuffer();
    case "text": {
      const size = op.size ?? 32;
      const color = op.color ?? "#ffffff";
      const label = String(op.text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const width = Math.max(size * 2, label.length * size * 0.62);
      const svg = Buffer.from(
        `<svg width="${Math.round(width)}" height="${Math.round(size * 1.3)}" xmlns="http://www.w3.org/2000/svg">
           <text x="0" y="${Math.round(size)}" font-family="sans-serif" font-size="${size}" fill="${color}">${label}</text>
         </svg>`,
      );
      return sharp(input).composite([{ input: svg, left: Math.round(op.x), top: Math.round(op.y) }]).png().toBuffer();
    }
    case "remove": {
      // 取区域主色的平均值做平涂，够用且不会把整张图糊掉；复杂擦除交给模型目标
      const region = sharp(input).extract({ left: op.x, top: op.y, width: op.width, height: op.height });
      const { dominant } = await region.stats();
      const hex = `#${[dominant.r, dominant.g, dominant.b].map((n) => Math.round(n).toString(16).padStart(2, "0")).join("")}`;
      const patch = Buffer.from(
        `<svg width="${op.width}" height="${op.height}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="${hex}"/></svg>`,
      );
      return sharp(input).composite([{ input: patch, left: op.x, top: op.y }]).png().toBuffer();
    }
    case "composite": {
      const overlay = existsSync(op.assetId) ? await readFile(op.assetId) : undefined;
      if (!overlay) throw new ExecutorError("NO_ASSET", `叠加素材不存在: ${op.assetId}`);
      const scaled = await sharp(overlay).ensureAlpha().toBuffer();
      return sharp(input)
        .composite([{ input: scaled, left: Math.round(op.x), top: Math.round(op.y), ...(op.opacity !== undefined ? { blend: "over" } : {}) }])
        .png()
        .toBuffer();
    }
  }
}

async function runOps(input: Buffer, ops: EditOp[]): Promise<{ buffer: Buffer; issues: Issue[] }> {
  if (!ops.length) throw new ExecutorError("BAD_CONFIG", "ops 为空，没有可执行的编辑");
  const issues = ops.flatMap((op, i) => validateOp(op, i));
  const error = issues.find((i) => i.level === "error");
  if (error) throw new ExecutorError("BAD_CONFIG", `编辑操作非法: ${error.message}`);
  let current = input;
  for (const op of ops) current = await applyOne(current, op);
  return { buffer: current, issues };
}

async function runOcr(
  input: Buffer,
  lang: string,
): Promise<{ text: string; confidence: number | undefined; langPath: string }> {
  let createWorker: ((langs: string, oem?: number, options?: Record<string, unknown>) => Promise<{ recognize: (b: Buffer) => Promise<{ data: { text: string; confidence?: number } }>; terminate: () => Promise<unknown> }>) | undefined;
  try {
    const mod = (await import("tesseract.js" as string)) as { createWorker?: typeof createWorker };
    createWorker = mod.createWorker;
  } catch {
    throw new ExecutorError("BAD_CONFIG", "未安装 tesseract.js，无法做文字识别");
  }
  if (!createWorker) throw new ExecutorError("BAD_CONFIG", "tesseract.js 版本不匹配，缺少 createWorker");

  // 优先用仓库自带的语言包（vendor/tessdata/*.traineddata.gz），没有才让 tesseract 联网下载。
  // 用 path 拼接而不是 new URL()：new URL 会被打包器当成静态资源去解析。
  const bundled = join(dirname(fileURLToPath(import.meta.url)), "../../../vendor/tessdata/");
  const langPath = existsSync(bundled) ? bundled : undefined;

  const worker = await createWorker(lang, 1, {
    ...(langPath ? { langPath, gzip: true, cacheMethod: "none" } : {}),
  });
  try {
    const result = await worker.recognize(input);
    const text = (result.data.text ?? "").trim();
    return { text, confidence: result.data.confidence, langPath: langPath ?? "remote" };
  } finally {
    await worker.terminate();
  }
}

export class LocalImageExecutor implements MediaExecutor {
  id = "local";

  accepts(domain: Domain, target: string): boolean {
    return domain === "image" && SUPPORTED_TARGETS.has(target);
  }

  async execute(payload: ModelPayload, _ctx?: ExecuteContext): Promise<ExecutionResult> {
    const started = Date.now();
    const task = String(payload.params.task ?? "").toLowerCase();
    const { buffer, origin } = await loadSource(payload);
    const quality = clampQuality(payload.params.quality);
    const format = normalizeFormat(payload.params.format, "jpeg");

    let output: Buffer;
    let mime: string;
    let raw: Record<string, unknown> = { task, origin };
    let text: string | undefined;
    let width: number | undefined;
    let height: number | undefined;

    switch (task) {
      case "compress": {
        const outFormat = normalizeFormat(payload.params.format, "jpeg");
        output = await serialize(outFormat, sharp(buffer).rotate(), quality).toBuffer();
        mime = mimeOf(outFormat);
        const meta = await sharp(buffer).metadata();
        raw = { ...raw, format: outFormat, quality, bytesBefore: buffer.length, bytesAfter: output.length, width: meta.width, height: meta.height };
        break;
      }

      case "resize": {
        const targetW = Number(payload.params.width);
        const targetH = Number(payload.params.height);
        if (!Number.isFinite(targetW) && !Number.isFinite(targetH)) {
          throw new ExecutorError("BAD_CONFIG", "改尺寸需要宽高：加一个 SP-xx 规格编号，或在 params 里给 width / height");
        }
        const pipeline = sharp(buffer)
          .rotate()
          .resize({
            width: Number.isFinite(targetW) ? targetW : undefined,
            height: Number.isFinite(targetH) ? targetH : undefined,
            fit: fitOption(payload.params.fit),
            withoutEnlargement: false,
          });
        output = await serialize(format, pipeline, quality).toBuffer();
        mime = mimeOf(format);
        const meta = await sharp(output).metadata();
        width = meta.width;
        height = meta.height;
        raw = { ...raw, format, width, height };
        break;
      }

      case "format": {
        const outFormat = normalizeFormat(payload.params.format, "png");
        output = await serialize(outFormat, sharp(buffer).rotate(), quality).toBuffer();
        mime = mimeOf(outFormat);
        raw = { ...raw, format: outFormat, quality };
        break;
      }

      case "upscale": {
        const scale = Math.min(8, Math.max(1, Number(payload.params.scale ?? 2)));
        const meta = await sharp(buffer).metadata();
        if (!meta.width || !meta.height) throw new ExecutorError("BAD_RESPONSE", "读不到原图尺寸");
        const targetW = Number(payload.params.width) || Math.round(meta.width * scale);
        const targetH = Number(payload.params.height) || Math.round(meta.height * scale);
        output = await serialize(
          format,
          sharp(buffer).rotate().resize({ width: targetW, height: targetH, kernel: "lanczos3", fit: "fill" }),
          quality,
        ).toBuffer();
        mime = mimeOf(format);
        width = targetW;
        height = targetH;
        raw = { ...raw, scale, from: { width: meta.width, height: meta.height }, to: { width: targetW, height: targetH } };
        break;
      }

      case "edit": {
        const meta = await sharp(buffer).metadata();
        const targetW = Number(payload.params.width) || meta.width;
        const targetH = Number(payload.params.height) || meta.height;
        const brightness = Number(payload.params.brightness ?? 1);
        const saturation = Number(payload.params.saturation ?? 1);
        let pipeline = sharp(buffer).rotate().resize({ width: targetW, height: targetH, fit: "cover" });
        if (brightness !== 1 || saturation !== 1) pipeline = pipeline.modulate({ brightness, saturation });
        output = await serialize(format, pipeline, quality).toBuffer();
        mime = mimeOf(format);
        width = targetW;
        height = targetH;
        raw = { ...raw, brightness, saturation, width, height };
        break;
      }

      case "cutout": {
        const tolerance = Math.min(255, Math.max(0, Number(payload.params.tolerance ?? 32)));
        const result = await cutout(buffer, tolerance);
        output = result.buffer;
        mime = "image/png";
        raw = { ...raw, method: result.method, tolerance, removedRatio: result.removedRatio };
        if (result.method === "flood-fill" && (result.removedRatio ?? 0) < 0.02) {
          raw.hint = "背景不是纯色，泛洪几乎没抠掉。复杂背景需要装 @imgly/background-removal-node 走 ML 抠图";
        }
        break;
      }

      case "ops": {
        const ops = (payload.params.ops ?? []) as EditOp[];
        const result = await runOps(buffer, Array.isArray(ops) ? ops : []);
        output = result.buffer;
        mime = "image/png";
        const meta = await sharp(output).metadata();
        width = meta.width;
        height = meta.height;
        raw = { ...raw, ops: (ops as EditOp[]).map((o) => o.op), width, height, issues: result.issues };
        break;
      }

      case "ocr": {
        const lang = String(payload.params.lang ?? "chi_sim+eng");
        const result = await runOcr(buffer, lang);
        text = result.text;
        mime = "text/plain";
        raw = { ...raw, lang, langPath: result.langPath, chars: text.length, confidence: result.confidence };
        break;
      }

      default:
        throw new ExecutorError("BAD_CONFIG", `local 执行器不支持 task=${task || "(空)"}`);
    }

    const assets: GeneratedAsset[] = [];
    if (text !== undefined) {
      assets.push({ media: "image", mime: mime!, text });
    } else {
      assets.push({ media: "image", mime: mime!, b64: output!.toString("base64") });
    }

    return {
      executor: this.id,
      assets,
      latencyMs: Date.now() - started,
      raw,
    };
  }
}

export { composeLayoutPoster, paletteHex } from "./poster.ts";
export type { PosterOptions, PosterResult } from "./poster.ts";

// 本机近似换光：方向渐变 + 高光 + 冷暖 + 暗角，不联网
export { relightImage, probeImageSize } from "./relight.ts";
export type { RelightOptions, RelightResult, RelightShape } from "./relight.ts";

// 分层交付：LayerDoc + 逐层 PNG → PSD / SVG / manifest / zip
export { deliver, buildLayeredSvg, writeLayeredPsd, inspectPsd, compositeLayers, compareImages, verifyComposite, packageDelivery } from "./deliver/index.ts";
export type { DeliverOptions } from "./deliver/index.ts";
export type { LayeredSvgOptions } from "./deliver/svg.ts";
export type { PsdOptions, PsdWriteResult } from "./deliver/psd.ts";
export type { VerifyLayer, VerifyOptions, VerifyResult } from "./deliver/verify.ts";
export type { PackageOptions } from "./deliver/package.ts";

export default LocalImageExecutor;
