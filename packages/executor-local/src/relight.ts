/**
 * 本机近似换光：不联网、不调模型，用方向渐变 + 高光 + 冷暖 + 暗角近似光源变化。
 *
 * 只做「方向 / 反差 / 冷暖」这一层，不做人脸结构识别，因此不会真的生成
 * 伦勃朗三角区或蝴蝶影——精确光型仍应交给图生图模型。用于没有配置模型时
 * 也能立即看到方向感，并且文案里必须标注「本机近似」。
 */
import sharp from "sharp";
import type { OverlayOptions } from "sharp";

export type RelightShape = "linear" | "backlight" | "center";

export type RelightOptions = {
  /** 光源位置（归一化 0..1）与形状 */
  light: { x: number; y: number; shape: RelightShape };
  /** 0..1 强度，控制反差、高光与暗角 */
  intensity: number;
  /** -1..1 冷暖，负数偏冷、正数偏暖 */
  warmth: number;
};

export type RelightResult = {
  buffer: Buffer;
  mime: string;
  width: number;
  height: number;
};

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

function gray(value: number): string {
  const c = Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
  return `#${c}${c}${c}`;
}

function svgOpen(w: number, h: number, defs: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs>${defs}</defs>`;
}

/** 方向渐变：亮端保持白色，暗端压到 gray(1-0.46*intensity) */
function linearLightSvg(w: number, h: number, x: number, y: number, intensity: number): Buffer {
  const lx = clamp01(x) * 100;
  const ly = clamp01(y) * 100;
  let rx = (1 - clamp01(x)) * 100;
  let ry = (1 - clamp01(y)) * 100;
  if (Math.abs(lx - rx) < 1 && Math.abs(ly - ry) < 1) {
    rx = 100;
    ry = 100;
  }
  const dark = gray(255 * (1 - 0.46 * intensity));
  const defs = `<linearGradient id="d" x1="${lx}%" y1="${ly}%" x2="${rx}%" y2="${ry}%">
    <stop offset="0%" stop-color="#ffffff"/><stop offset="34%" stop-color="#ffffff"/>
    <stop offset="100%" stop-color="${dark}"/>
  </linearGradient>`;
  return Buffer.from(`${svgOpen(w, h, defs)}<rect width="100%" height="100%" fill="url(#d)"/></svg>`);
}

/** 受光侧高光：白色 screen 层，透明度从光源处向外衰减 */
function linearHighlightSvg(w: number, h: number, x: number, y: number, intensity: number): Buffer {
  const lx = clamp01(x) * 100;
  const ly = clamp01(y) * 100;
  let rx = (1 - clamp01(x)) * 100;
  let ry = (1 - clamp01(y)) * 100;
  if (Math.abs(lx - rx) < 1 && Math.abs(ly - ry) < 1) {
    rx = 100;
    ry = 100;
  }
  const peak = (0.26 * intensity).toFixed(3);
  const defs = `<linearGradient id="h" x1="${lx}%" y1="${ly}%" x2="${rx}%" y2="${ry}%">
    <stop offset="0%" stop-color="#ffffff" stop-opacity="${peak}"/>
    <stop offset="52%" stop-color="#ffffff" stop-opacity="0"/>
  </linearGradient>`;
  return Buffer.from(`${svgOpen(w, h, defs)}<rect width="100%" height="100%" fill="url(#h)"/></svg>`);
}

/** 中心暗化：给背光 / 剪影用 */
function centerShadeSvg(w: number, h: number, intensity: number): Buffer {
  const defs = `<radialGradient id="s" cx="50%" cy="50%" r="72%">
    <stop offset="0%" stop-color="#000000" stop-opacity="${(0.42 * intensity).toFixed(3)}"/>
    <stop offset="62%" stop-color="#000000" stop-opacity="0"/>
  </radialGradient>`;
  return Buffer.from(`${svgOpen(w, h, defs)}<rect width="100%" height="100%" fill="url(#s)"/></svg>`);
}

/** 边缘高光：给逆光 / 轮廓光用 */
function edgeGlowSvg(w: number, h: number, intensity: number): Buffer {
  const defs = `<radialGradient id="e" cx="50%" cy="50%" r="72%">
    <stop offset="48%" stop-color="#ffffff" stop-opacity="0"/>
    <stop offset="100%" stop-color="#ffffff" stop-opacity="${(0.34 * intensity).toFixed(3)}"/>
  </radialGradient>`;
  return Buffer.from(`${svgOpen(w, h, defs)}<rect width="100%" height="100%" fill="url(#e)"/></svg>`);
}

/** 中心提亮：给烛火 / 实景灯用 */
function centerGlowSvg(w: number, h: number, intensity: number): Buffer {
  const defs = `<radialGradient id="g" cx="50%" cy="50%" r="58%">
    <stop offset="0%" stop-color="#ffffff" stop-opacity="${(0.32 * intensity).toFixed(3)}"/>
    <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
  </radialGradient>`;
  return Buffer.from(`${svgOpen(w, h, defs)}<rect width="100%" height="100%" fill="url(#g)"/></svg>`);
}

/** 暗角：压住四角，把注意力收回主体 */
function vignetteSvg(w: number, h: number, intensity: number): Buffer {
  const defs = `<radialGradient id="v" cx="50%" cy="50%" r="76%">
    <stop offset="52%" stop-color="#000000" stop-opacity="0"/>
    <stop offset="100%" stop-color="#000000" stop-opacity="${(0.30 * intensity).toFixed(3)}"/>
  </radialGradient>`;
  return Buffer.from(`${svgOpen(w, h, defs)}<rect width="100%" height="100%" fill="url(#v)"/></svg>`);
}

function tintSvg(w: number, h: number, color: string, opacity: number): Buffer {
  return Buffer.from(
    `${svgOpen(w, h, "")}<rect width="100%" height="100%" fill="${color}" fill-opacity="${opacity.toFixed(3)}"/></svg>`,
  );
}

export async function probeImageSize(input: Buffer): Promise<{ width: number; height: number }> {
  const meta = await sharp(input).metadata();
  return { width: meta.width ?? 0, height: meta.height ?? 0 };
}

export async function relightImage(input: Buffer, opts: RelightOptions): Promise<RelightResult> {
  const meta = await sharp(input).metadata();
  const srcW = meta.width ?? 0;
  const srcH = meta.height ?? 0;
  if (!srcW || !srcH) throw new Error("无法读取图片尺寸");

  // 超过 2048 先缩到长边 2048，换光是像素级叠加，没必要保留原尺寸慢慢跑
  const scale = Math.min(1, 2048 / Math.max(srcW, srcH));
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));

  const intensity = clamp01(opts.intensity);
  const warmth = Math.min(1, Math.max(-1, opts.warmth));

  const brightness = 1 - 0.05 * intensity + 0.02 * Math.max(0, warmth);
  const saturation = 1 + 0.08 * intensity;
  const contrast = 1 + 0.18 * intensity;

  let pipeline = sharp(input)
    .rotate()
    .resize({ width, height, fit: "fill" })
    .modulate({ brightness, saturation })
    .linear(contrast, 128 * (1 - contrast));

  const layers: OverlayOptions[] = [];
  const shape = opts.light.shape;

  if (shape === "linear") {
    layers.push({ input: linearLightSvg(width, height, opts.light.x, opts.light.y, intensity), blend: "multiply" });
    layers.push({ input: linearHighlightSvg(width, height, opts.light.x, opts.light.y, intensity), blend: "screen" });
  } else if (shape === "backlight") {
    layers.push({ input: centerShadeSvg(width, height, intensity), blend: "over" });
    layers.push({ input: edgeGlowSvg(width, height, intensity), blend: "screen" });
  } else {
    layers.push({ input: centerGlowSvg(width, height, intensity), blend: "screen" });
  }

  if (Math.abs(warmth) > 0.05) {
    const color = warmth > 0 ? "#ff9a4d" : "#5b8dff";
    layers.push({ input: tintSvg(width, height, color, 0.5 * Math.abs(warmth)), blend: "soft-light" });
  }

  if (intensity > 0.15) {
    layers.push({ input: vignetteSvg(width, height, intensity), blend: "over" });
  }

  const buffer = await pipeline.composite(layers).png({ compressionLevel: 9 }).toBuffer();
  return { buffer, mime: "image/png", width, height };
}
