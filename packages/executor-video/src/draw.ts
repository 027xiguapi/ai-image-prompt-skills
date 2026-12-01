/**
 * 绘图原语：手绘线条、逐字揭开、确定性随机。
 *
 * 两种画面引擎（逐笔 / 程序动画）共用这里，保证同一个分镜在两种模式下
 * 字号、断行、颜色来源一致，只有"怎么出现"不同。
 */
import { textWidth, wrapText, type Geometry } from "./layout.ts";
import { isDark, type Palette } from "./palette.ts";

export function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export const easeOutCubic = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);

export function esc(text: string): string {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** 折线抖动：相邻点之间插中点、沿法线偏移，出"手抖"的笔迹 */
export function roughPath(rnd: () => number, points: Array<[number, number]>, amp = 2): { d: string; len: number } {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[i + 1];
    pts.push([x1, y1]);
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy) || 1;
    const nx = -dy / dist;
    const ny = dx / dist;
    const segments = dist > 160 ? 3 : dist > 60 ? 2 : 1;
    for (let s = 1; s <= segments; s++) {
      const f = s / (segments + 1);
      const jitter = (rnd() - 0.5) * 2 * amp;
      pts.push([x1 + dx * f + nx * jitter, y1 + dy * f + ny * jitter]);
    }
  }
  pts.push(points[points.length - 1]);

  let len = 0;
  let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    d += ` L ${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)}`;
  }
  return { d, len };
}

export function stroke(d: string, len: number, t: number, color: string, width: number, opacity = 1): string {
  const p = clamp01(t);
  if (p <= 0) return "";
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="${len.toFixed(1)}" stroke-dashoffset="${(len * (1 - p)).toFixed(1)}" opacity="${opacity}"/>`;
}

export function roughLine(rnd: () => number, x1: number, y1: number, x2: number, y2: number, amp = 1.8) {
  return roughPath(rnd, [
    [x1, y1],
    [x2, y2],
  ], amp);
}

export function roughBox(rnd: () => number, x: number, y: number, w: number, h: number, amp = 2.4) {
  return roughPath(
    rnd,
    [
      [x, y],
      [x + w, y - 1],
      [x + w + 1, y + h],
      [x - 2, y + h + 1],
      [x - 1, y],
    ],
    amp,
  );
}

export function roughCircle(rnd: () => number, cx: number, cy: number, r: number, amp = 1.6) {
  const steps = 26;
  const start = rnd() * Math.PI * 2;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const a = start + (i / steps) * Math.PI * 2;
    const rr = r + (rnd() - 0.5) * 2 * amp;
    pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.98]);
  }
  return roughPath(rnd, pts, amp * 0.6);
}

export function arrowPath(rnd: () => number, x1: number, y1: number, x2: number, y2: number) {
  const main = roughLine(rnd, x1, y1, x2, y2, 1.2);
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLen = 18;
  const head = (a: number) => roughLine(rnd, x2, y2, x2 - Math.cos(angle + a) * headLen, y2 - Math.sin(angle + a) * headLen, 0.8);
  const h1 = head(0.42);
  const h2 = head(-0.42);
  return { d: `${main.d} ${h1.d} ${h2.d}`, len: main.len + h1.len + h2.len };
}

export interface WriteOptions {
  text: string;
  x: number;
  y: number;
  size: number;
  color: string;
  maxWidth: number;
  anchor?: "start" | "middle";
  lineHeight?: number;
  weight?: number;
  opacity?: number;
  font: string;
  /** 逐字揭开的进度 0..1；1 表示全写完 */
  t: number;
  /** 每行开始的时间偏移，多行时错开更自然 */
  stagger?: number;
}

/** 逐字写出：每行一个 clipPath，从左往右揭开；宽度留 12% 余量，避免最后一笔被切 */
export function writeLines(options: WriteOptions): { svg: string; lines: string[]; height: number; idPrefix: string } {
  const { text, x, y, size, color, maxWidth } = options;
  const lines = wrapText(text, size, maxWidth);
  const lh = size * (options.lineHeight ?? 1.4);
  const anchor = options.anchor ?? "start";
  const stagger = options.stagger ?? 0.14;
  const total = lines.length;
  const span = total > 1 ? stagger * (total - 1) : 0;
  const perLine = Math.max(0.25, 1 - span);
  const idPrefix = `w${hashString(`${text}|${x}|${y}|${size}`).toString(36)}`;

  let svg = "";
  lines.forEach((line, i) => {
    const w = textWidth(line, size);
    const left = anchor === "middle" ? x - w / 2 : x;
    const local = clamp01((options.t - i * stagger) / perLine);
    if (local <= 0) return;
    const clip = `${idPrefix}${i}`;
    const baseline = y + i * lh;
    const reveal = Math.min(w + size * 0.18, w * local + size * 0.18 * Math.min(1, local * 3));
    svg += `<clipPath id="${clip}"><rect x="${left.toFixed(1)}" y="${(baseline - size * 0.98).toFixed(1)}" width="${reveal.toFixed(1)}" height="${(size * 1.34).toFixed(1)}"/></clipPath>`;
    svg += `<text x="${left.toFixed(1)}" y="${baseline.toFixed(1)}" font-family="${esc(options.font)}" font-size="${size.toFixed(1)}" font-weight="${options.weight ?? 500}" fill="${color}" ${options.opacity !== undefined ? `opacity="${options.opacity}"` : ""} clip-path="url(#${clip})">${esc(line)}</text>`;
  });

  return { svg, lines, height: total * lh, idPrefix };
}

/** 直接写文字（程序动画模式用：精确、无手写感、整体淡入） */
export function plainText(options: {
  text: string;
  x: number;
  y: number;
  size: number;
  color: string;
  maxWidth: number;
  anchor?: "start" | "middle";
  lineHeight?: number;
  weight?: number;
  opacity?: number;
  font: string;
}): { svg: string; height: number; lines: string[] } {
  const lines = wrapText(options.text, options.size, options.maxWidth);
  const lh = options.size * (options.lineHeight ?? 1.4);
  const svg = lines
    .map(
      (line, i) =>
        `<text x="${options.x.toFixed(1)}" y="${(options.y + i * lh).toFixed(1)}" text-anchor="${options.anchor ?? "start"}" font-family="${esc(options.font)}" font-size="${options.size.toFixed(1)}" font-weight="${options.weight ?? 500}" fill="${options.color}" opacity="${options.opacity ?? 1}">${esc(line)}</text>`,
    )
    .join("");
  return { svg, height: lines.length * lh, lines };
}

/** 纸张颗粒 + 四角压暗：静止不动，避免整片像一张干净的 PPT 底 */
export function paperTexture(geo: Geometry, pal: Palette, seed: number): string {
  const rnd = mulberry32(seed ^ 0x9e3779b9);
  const count = Math.round((geo.width * geo.height) / 26000);
  const dots: string[] = [];
  for (let i = 0; i < count; i++) {
    const x = rnd() * geo.width;
    const y = rnd() * geo.height;
    const r = 0.6 + rnd() * 1.1;
    dots.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}"/>`);
  }
  const dark = isDark(pal.paper);
  const vig = dark ? "#ffffff" : "#000000";
  return `<defs><radialGradient id="mf-vig" cx="50%" cy="46%" r="72%">
    <stop offset="58%" stop-color="${vig}" stop-opacity="0"/>
    <stop offset="100%" stop-color="${vig}" stop-opacity="${dark ? 0.16 : 0.07}"/>
  </radialGradient></defs>
  <g fill="${pal.ink}" opacity="${dark ? 0.05 : 0.045}">${dots.join("")}</g>
  <rect width="${geo.width}" height="${geo.height}" fill="url(#mf-vig)"/>`;
}

/** 底纹：跟着镜头缓慢平移，制造"纸比画面更大"的视差 */
export function gridLayer(geo: Geometry, pal: Palette, progress = 0): string {
  if (pal.grid === "none") return "";
  const step = pal.grid === "grid" ? Math.round(geo.width / 24) : Math.round(geo.width / 20);
  const shift = Math.round(progress * step * 0.6);
  if (pal.grid === "grid") {
    let d = "";
    for (let x = step - shift; x < geo.width + step; x += step) d += `M ${x} 0 L ${x} ${geo.height} `;
    for (let y = step - shift; y < geo.height + step; y += step) d += `M 0 ${y} L ${geo.width} ${y} `;
    return `<path d="${d}" stroke="${pal.gridColor}" stroke-width="1" opacity="0.55" fill="none"/>`;
  }
  const dots: string[] = [];
  for (let x = step - shift; x < geo.width + step; x += step) {
    for (let y = step - shift; y < geo.height + step; y += step) {
      dots.push(`<circle cx="${x}" cy="${y}" r="${pal.grid === "chalk" ? 1.4 : 1.8}"/>`);
    }
  }
  return `<g fill="${pal.gridColor}" opacity="${pal.grid === "chalk" ? 0.5 : 0.7}">${dots.join("")}</g>`;
}

/** 镜头：只做小幅推拉摇，作用在画面内容上，页头页脚与字幕保持不动 */
export function cameraTransform(camera: string, progress: number, geo: Geometry): string {
  const p = clamp01(progress);
  const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
  const cx = geo.width / 2;
  const cy = (geo.contentTop + geo.contentBottom) / 2;
  let scale = 1;
  let tx = 0;
  switch (camera) {
    case "push":
      scale = 1 + 0.05 * e;
      break;
    case "pull":
      scale = 1.05 - 0.05 * e;
      break;
    case "pan-left":
      scale = 1.03;
      tx = (0.5 - e) * geo.width * 0.045;
      break;
    case "pan-right":
      scale = 1.03;
      tx = (e - 0.5) * geo.width * 0.045;
      break;
    default:
      return "";
  }
  return `translate(${(cx + tx).toFixed(1)} ${cy.toFixed(1)}) scale(${scale.toFixed(4)}) translate(${(-cx).toFixed(1)} ${(-cy).toFixed(1)})`;
}
