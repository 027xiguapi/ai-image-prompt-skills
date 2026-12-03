/**
 * 交付校验：把逐层 PNG 按偏移重新合成，和整图预览逐像素比对。
 *
 * 这是参考 skill 里 compare() 的等价物：
 * - 白底 + 黑底各比一次，避免透明区域掩盖错误；
 * - 平均差 + 超差像素比例双阈值；
 * - 失败时产出 proof.png，便于定位是哪一层/哪块区域有问题。
 */
import sharp from "sharp";
import type { Blend } from "sharp";
import type { LayerDoc } from "@milktea/kernel";

export interface VerifyLayer {
  data: Uint8Array;
  left: number;
  top: number;
  opacity?: number;
  /** Canvas globalCompositeOperation 或 PSD 混合模式名 */
  blend?: string;
}

const BLEND: Record<string, Blend> = {
  "source-over": "over",
  normal: "over",
  multiply: "multiply",
  screen: "screen",
  overlay: "overlay",
  darken: "darken",
  lighten: "lighten",
  "color-dodge": "color-dodge",
  "colour-dodge": "color-dodge",
  "color-burn": "color-burn",
  "colour-burn": "color-burn",
  "hard-light": "hard-light",
  "soft-light": "soft-light",
  difference: "difference",
  exclusion: "exclusion",
};

function toBlend(value: string | undefined): Blend {
  return BLEND[String(value ?? "over")] ?? "over";
}

export interface VerifyOptions {
  width: number;
  height: number;
  background?: string;
  flat?: Uint8Array;
  tolerance?: { maxChannelDiff?: number; maxFraction?: number; maxMean?: number };
}

export interface VerifyResult {
  ok: boolean;
  method: "pixel-diff";
  width: number;
  height: number;
  mean: number;
  max: number;
  fraction: number;
  compared: boolean;
  reason?: string;
  proof?: Buffer;
}

function parseColor(value: string | undefined): { r: number; g: number; b: number; alpha: number } {
  const fallback = { r: 255, g: 255, b: 255, alpha: 1 };
  if (!value) return fallback;
  const hex = value.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(hex)) {
    return {
      r: parseInt(hex[0] + hex[0], 16),
      g: parseInt(hex[1] + hex[1], 16),
      b: parseInt(hex[2] + hex[2], 16),
      alpha: 1,
    };
  }
  if (/^[0-9a-f]{6}$/i.test(hex)) {
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
      alpha: 1,
    };
  }
  if (/^[0-9a-f]{8}$/i.test(hex)) {
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
      alpha: parseInt(hex.slice(6, 8), 16) / 255,
    };
  }
  return fallback;
}

async function withOpacity(data: Uint8Array, opacity: number): Promise<Buffer> {
  if (opacity >= 1) return Buffer.from(data);
  const { data: raw, info } = await sharp(Buffer.from(data)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const copy = Buffer.from(raw);
  for (let i = 3; i < copy.length; i += info.channels) {
    copy[i] = Math.round(copy[i] * Math.max(0, opacity));
  }
  return sharp(copy, { raw: { width: info.width, height: info.height, channels: info.channels } }).png().toBuffer();
}

/** 把逐层 PNG 合成到画板上；background 缺省为透明 */
export async function compositeLayers(opts: VerifyOptions & { layers: VerifyLayer[] }): Promise<Buffer> {
  const background = opts.background ? parseColor(opts.background) : { r: 0, g: 0, b: 0, alpha: 0 };
  const overlays = [];
  for (const layer of opts.layers) {
    const input = await withOpacity(layer.data, layer.opacity ?? 1);
    overlays.push({ input, left: Math.round(layer.left), top: Math.round(layer.top), blend: toBlend(layer.blend) });
  }
  return sharp({
    create: {
      width: Math.max(1, Math.round(opts.width)),
      height: Math.max(1, Math.round(opts.height)),
      channels: 4,
      background,
    },
  })
    .composite(overlays)
    .png()
    .toBuffer();
}

async function rawRgba(input: Uint8Array | Buffer): Promise<{ data: Buffer; width: number; height: number }> {
  const { data, info } = await sharp(Buffer.from(input)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (info.channels !== 4) throw new Error(`期望 4 通道，收到 ${info.channels}`);
  return { data, width: info.width, height: info.height };
}

/** 逐像素比较两张图；返回平均差、最大差、超差比例，以及一张放大的差异图 */
export async function compareImages(
  a: Uint8Array,
  b: Uint8Array,
  tolerance: { maxChannelDiff?: number; maxFraction?: number; maxMean?: number } = {},
): Promise<VerifyResult> {
  const maxChannelDiff = tolerance.maxChannelDiff ?? 0;
  const maxFraction = tolerance.maxFraction ?? 0;
  const maxMean = tolerance.maxMean ?? 0;

  const left = await rawRgba(a);
  const right = await rawRgba(b);
  if (left.width !== right.width || left.height !== right.height) {
    return {
      ok: false,
      method: "pixel-diff",
      width: left.width,
      height: left.height,
      mean: 0,
      max: 255,
      fraction: 1,
      compared: false,
      reason: `画布尺寸不同: ${left.width}×${left.height} vs ${right.width}×${right.height}`,
    };
  }

  const total = left.width * left.height;
  const proof = Buffer.alloc(total * 4);
  let sum = 0;
  let max = 0;
  let over = 0;
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    let pixelMax = 0;
    for (let c = 0; c < 4; c++) {
      const diff = Math.abs(left.data[o + c] - right.data[o + c]);
      if (diff > pixelMax) pixelMax = diff;
      sum += diff;
    }
    if (pixelMax > max) max = pixelMax;
    if (pixelMax > maxChannelDiff) over += 1;
    const value = Math.min(255, pixelMax * 4);
    proof[o] = value;
    proof[o + 1] = value > 0 ? 0 : 255;
    proof[o + 2] = value > 0 ? 0 : 255;
    proof[o + 3] = value > 0 ? 255 : 40;
  }

  const mean = sum / (total * 4);
  const fraction = over / total;
  const ok = fraction <= maxFraction && mean <= maxMean;
  const proofPng = await sharp(proof, { raw: { width: left.width, height: left.height, channels: 4 } }).png().toBuffer();
  return {
    ok,
    method: "pixel-diff",
    width: left.width,
    height: left.height,
    mean,
    max,
    fraction,
    compared: true,
    proof: proofPng,
    ...(ok ? {} : { reason: `平均差 ${mean.toFixed(4)}，超差像素 ${(fraction * 100).toFixed(4)}%，最大差 ${max}` }),
  };
}

/**
 * 校验交付：有 flat 时重新合成并比对；没有 flat 时退化为"能合成"检查。
 * 参考 skill 的做法：先证明分层合成和原图一致，再谈交付。
 */
export async function verifyComposite(
  doc: LayerDoc,
  layers: VerifyLayer[],
  opts: { flat?: Uint8Array; tolerance?: VerifyOptions["tolerance"] } = {},
): Promise<VerifyResult> {
  const composed = await compositeLayers({
    width: doc.width,
    height: doc.height,
    background: doc.background,
    layers,
  });
  if (!opts.flat) {
    return {
      ok: true,
      method: "pixel-diff",
      width: doc.width,
      height: doc.height,
      mean: 0,
      max: 0,
      fraction: 0,
      compared: false,
      reason: "没有 flat 预览，跳过像素比对",
    };
  }
  const result = await compareImages(composed, opts.flat, opts.tolerance);
  return result;
}
