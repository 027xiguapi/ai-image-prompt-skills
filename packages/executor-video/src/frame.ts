/**
 * 逐笔引擎：一个场景 + 一个进度（0..1）→ 一张 SVG。
 *
 * 整片是「时间的纯函数」：第 t 秒的画面只由分镜、进度和种子决定，
 * 跟之前播过什么无关，所以能并行渲染、能跳帧、能确定性复现。
 *
 * 三种出现方式，够用且便宜：
 *   - 逐笔描线：路径按 stroke-dashoffset 走，像笔在纸上划过去
 *   - 逐字写出：文字用 clipPath 从左往右揭开
 *   - 淡入：底板、色块用 opacity
 */
import { geometry, wrapText, textWidth, fitSize, type Geometry } from "./layout.ts";
import { isDark, type Palette } from "./palette.ts";
import type { Scene } from "./storyboard.ts";
import {
  arrowPath,
  clamp01,
  esc,
  mulberry32,
  roughBox,
  roughCircle,
  roughLine,
  roughPath,
  stroke,
  writeLines,
} from "./draw.ts";
import { programFrame } from "./program.ts";

export type FrameMode = "single" | "islands" | "acts" | "program";

export interface FrameInput {
  scene: Scene;
  index: number;
  total: number;
  /** 场景内进度 0..1 */
  progress: number;
  drawRatio: number;
  caption: string;
  docTitle: string;
  palette: Palette;
  width: number;
  height: number;
  subtitle: boolean;
  seed: number;
  mode?: FrameMode;
}

interface Drawable {
  render: (t: number) => string;
  weight: number;
}

class Canvas {
  parts: Drawable[] = [];
  rnd: () => number;
  font: string;

  constructor(seed: number, font: string) {
    this.rnd = mulberry32(seed);
    this.font = font;
  }

  add(weight: number, render: (t: number) => string): void {
    this.parts.push({ weight, render });
  }

  /** 逐字写出；返回占高，方便往下排 */
  write(options: {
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
    stagger?: number;
  }): number {
    const { svg, height } = writeLines({ ...options, font: this.font, t: 1, stagger: options.stagger });
    const lines = Math.max(1, Math.round(height / (options.size * (options.lineHeight ?? 1.4))));
    this.add(Math.max(0.6, lines * 0.85), (t) =>
      writeLines({ ...options, font: this.font, t, stagger: options.stagger }).svg,
    );
    return height;
  }
}

export function sceneHasBody(scene: Scene): boolean {
  return Boolean(
    (scene.bullets && scene.bullets.length > 0) ||
      scene.formula ||
      (scene.steps && scene.steps.length > 0) ||
      scene.left ||
      scene.right,
  );
}

function gridLayer(geo: Geometry, pal: Palette): string {
  if (pal.grid === "none") return "";
  const step = pal.grid === "grid" ? Math.round(geo.width / 24) : Math.round(geo.width / 20);
  if (pal.grid === "grid") {
    let d = "";
    for (let x = step; x < geo.width; x += step) d += `M ${x} 0 L ${x} ${geo.height} `;
    for (let y = step; y < geo.height; y += step) d += `M 0 ${y} L ${geo.width} ${y} `;
    return `<path d="${d}" stroke="${pal.gridColor}" stroke-width="1" opacity="0.55" fill="none"/>`;
  }
  const dots: string[] = [];
  for (let x = step; x < geo.width; x += step) {
    for (let y = step; y < geo.height; y += step) dots.push(`<circle cx="${x}" cy="${y}" r="${pal.grid === "chalk" ? 1.4 : 1.8}"/>`);
  }
  return `<g fill="${pal.gridColor}" opacity="${pal.grid === "chalk" ? 0.5 : 0.7}">${dots.join("")}</g>`;
}

function subtitleLayer(geo: Geometry, pal: Palette, caption: string): string {
  const text = caption.trim();
  if (!text) return "";
  const dark = isDark(pal.paper);
  const maxW = geo.contentW - 72;
  const size = Math.round(fitSize(text, Math.round(42 * geo.scale), maxW * 2, 0.7));
  const lines = wrapText(text, size, maxW).slice(0, 3);
  const plateH = Math.max(geo.subtitleBottom - geo.subtitleTop, lines.length * size * 1.42 + 34);
  const top = geo.subtitleBottom - plateH - 6;
  const cx = geo.width / 2;
  const firstBaseline = top + 30 + size;

  let out = `<rect x="${(geo.margin - 26).toFixed(1)}" y="${top.toFixed(1)}" width="${(geo.contentW + 52).toFixed(1)}" height="${plateH.toFixed(1)}" rx="${Math.round(20 * geo.scale)}" fill="${dark ? "rgba(0,0,0,0.45)" : "rgba(255,255,255,0.86)"}" stroke="${pal.sub}" stroke-opacity="0.22" stroke-width="1.5"/>`;
  lines.forEach((line, i) => {
    out += `<text x="${cx.toFixed(1)}" y="${(firstBaseline + i * size * 1.42).toFixed(1)}" text-anchor="middle" font-family="${esc(pal.font)}" font-size="${size}" font-weight="500" fill="${pal.ink}" opacity="0.94">${esc(line)}</text>`;
  });
  return out;
}

function truncate(text: string, max: number): string {
  const chars = [...text];
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : text;
}

/** 标题 + 手绘双下划线；返回下划线所在 y，方便继续排 */
function drawHeading(canvas: Canvas, geo: Geometry, pal: Palette, text: string, y: number, maxWidth = geo.contentW): number {
  const size = Math.round(fitSize(text, Math.round(66 * geo.scale), maxWidth));
  const height = canvas.write({ text, x: geo.margin, y, size, color: pal.ink, maxWidth, weight: 600, lineHeight: 1.3 });
  const bottom = y + height - size * 0.42;
  const w = Math.min(maxWidth * 0.42, Math.max(160 * geo.scale, textWidth(text, size) * 0.92));
  const rnd = canvas.rnd;
  const l1 = roughLine(rnd, geo.margin, bottom, geo.margin + w, bottom, 1.6);
  const l2 = roughLine(rnd, geo.margin + 3, bottom + 7 * geo.scale, geo.margin + w * 0.74, bottom + 7 * geo.scale, 1.3);
  canvas.add(0.7, (t) =>
    stroke(l1.d, l1.len, t, pal.accent, 5 * geo.scale) +
    stroke(l2.d, l2.len, Math.max(0, t - 0.3) / 0.7, pal.accent, 2.2 * geo.scale, 0.65),
  );
  return bottom;
}

/** 内容块垂直分布：块高已知时按"略偏上"的黄金位置摆放，避免大片空白堆在底部 */
function blockTop(geo: Geometry, blockH: number): number {
  const area = geo.contentBottom - geo.contentTop;
  const slack = Math.max(0, area - blockH);
  return geo.contentTop + slack * 0.38;
}

function strokeFrame(input: FrameInput): string {
  const { scene, palette: pal, width, height } = input;
  const geo = geometry(width, height);
  const canvas = new Canvas(input.seed, pal.font);
  const s = geo.scale;
  const p = clamp01(input.progress);
  const drawWindow = Math.max(0.25, input.drawRatio);
  const ink = pal.ink;
  const sub = pal.sub;
  const kicker = `${String(input.index + 1).padStart(2, "0")} / ${String(input.total).padStart(2, "0")}`;
  const isActs = input.mode === "acts";

  switch (scene.kind) {
    case "title": {
      const title = scene.title || input.docTitle;
      const size = Math.round(fitSize(title, 96 * s, geo.contentW, 0.5));
      const lines = wrapText(title, size, geo.contentW);
      const blockH = lines.length * size * 1.24 + (scene.narration ? 150 * s : 0);
      const y = blockTop(geo, blockH) + size * 0.9;

      if (isActs) {
        canvas.write({
          text: `第 ${input.index + 1} 幕`,
          x: geo.margin,
          y: y - size * 0.95,
          size: Math.round(30 * s),
          color: sub,
          maxWidth: geo.contentW,
          weight: 500,
          opacity: 0.85,
        });
      }
      canvas.write({ text: title, x: geo.margin, y, size, color: ink, maxWidth: geo.contentW, weight: 700, lineHeight: 1.24 });
      const bottom = y + (lines.length - 1) * size * 1.24;
      const w = Math.min(geo.contentW * 0.66, Math.max(...lines.map((l) => textWidth(l, size))));
      const l1 = roughLine(canvas.rnd, geo.margin, bottom + 42 * s, geo.margin + w, bottom + 42 * s, 2);
      const l2 = roughLine(canvas.rnd, geo.margin + 4, bottom + 52 * s, geo.margin + w * 0.78, bottom + 52 * s, 1.6);
      canvas.add(0.9, (t) =>
        stroke(l1.d, l1.len, t, pal.accent, 7 * s) + stroke(l2.d, l2.len, Math.max(0, t - 0.3) / 0.7, pal.accent, 3 * s, 0.6),
      );
      if (scene.narration) {
        canvas.write({
          text: scene.narration,
          x: geo.margin,
          y: bottom + 132 * s,
          size: Math.round(44 * s),
          color: ink,
          maxWidth: geo.contentW * 0.9,
          lineHeight: 1.55,
          opacity: 0.82,
          weight: 500,
        });
      }
      break;
    }

    case "formula": {
      const headingBottom = drawHeading(canvas, geo, pal, scene.title ?? "结论", geo.contentTop + 60 * s);
      const formula = scene.formula || scene.narration;
      const size = Math.round(fitSize(formula, 104 * s, geo.contentW * 0.9, 0.45));
      const cy = headingBottom + (geo.contentBottom - headingBottom) * 0.42;
      const measured = textWidth(formula, size) * 1.1;
      const padX = 56 * s;
      const padY = 44 * s;
      const box = roughBox(canvas.rnd, geo.width / 2 - measured / 2 - padX, cy - size * 0.9 - padY, measured + padX * 2, size * 1.16 + padY * 2, 2.6);
      canvas.add(1.1, (t) => stroke(box.d, box.len, t, pal.accent, 4 * s, 0.9));
      canvas.write({ text: formula, x: geo.width / 2, y: cy, size, color: ink, maxWidth: geo.contentW, anchor: "middle", weight: 600 });
      if (scene.note) {
        canvas.write({
          text: scene.note,
          x: geo.width / 2,
          y: cy + size * 1.1 + padY + 60 * s,
          size: Math.round(42 * s),
          color: sub,
          maxWidth: geo.contentW * 0.84,
          anchor: "middle",
          lineHeight: 1.5,
        });
      }
      break;
    }

    case "islands":
    case "compare": {
      const headingBottom = drawHeading(canvas, geo, pal, scene.title ?? (scene.kind === "islands" ? "两个语义岛" : "对比"), geo.contentTop + 60 * s);
      const gap = 56 * s;
      const cardW = (geo.contentW - gap) / 2;
      let top = headingBottom + 70 * s;
      const left = scene.left ?? { title: "A", items: [] };
      const right = scene.right ?? { title: "B", items: [] };
      const itemSize = Math.round(40 * s);

      // 卡片高度跟着内容走：两列取较高的那个，避免大片空框
      const natural = (col: { title: string; items: string[] }) => {
        const head = col.title ? 62 * s : 0;
        const items = col.items.slice(0, 5).reduce((sum, item) => {
          const lines = wrapText(item, itemSize, cardW - 110 * s);
          return sum + lines.length * itemSize * 1.45 + 30 * s;
        }, 0);
        return Math.max(300 * s, 76 * s + head + items + 40 * s);
      };
      const cardH = Math.min(Math.max(natural(left), natural(right)), geo.contentBottom - top - 40 * s);
      const fill = isDark(pal.paper) ? "rgba(255,255,255,0.05)" : "rgba(255,255,255,0.55)";
      const offsetY = Math.max(0, (geo.contentBottom - top - cardH) * 0.2);
      top += offsetY;

      const island = (col: { title: string; items: string[] }, x: number) => {
        const box = roughBox(canvas.rnd, x, top, cardW, cardH, 2.2);
        canvas.add(0.9, (t) => {
          const reveal = stroke(box.d, box.len, t, pal.accent, 3 * s, 0.85);
          const fade = clamp01((t - 0.15) / 0.5);
          return `<rect x="${x + 4}" y="${top + 4}" width="${cardW - 8}" height="${cardH - 8}" rx="${18 * s}" fill="${fill}" opacity="${fade.toFixed(2)}"/>${reveal}`;
        });
        let y = top + 76 * s;
        if (col.title) {
          canvas.write({ text: col.title, x: x + 36 * s, y, size: Math.round(48 * s), color: pal.accent, maxWidth: cardW - 72 * s, weight: 600 });
          y += 62 * s;
          const rule = roughLine(canvas.rnd, x + 36 * s, y, x + 36 * s + cardW * 0.42, y, 1.2);
          canvas.add(0.4, (t) => stroke(rule.d, rule.len, t, pal.accent, 2.4 * s, 0.55));
          y += 54 * s;
        }
        for (const item of col.items.slice(0, 5)) {
          const dot = roughCircle(canvas.rnd, x + 46 * s, y - 14 * s, 6 * s, 1);
          canvas.add(0.35, (t) => stroke(dot.d, dot.len, t, pal.accent, 2.6 * s));
          const used = canvas.write({
            text: item,
            x: x + 74 * s,
            y,
            size: itemSize,
            color: ink,
            maxWidth: cardW - 110 * s,
            lineHeight: 1.45,
          });
          y += used + 30 * s;
        }
      };

      island(left, geo.margin);
      const midX = geo.margin + cardW + gap / 2;
      const arrow = arrowPath(canvas.rnd, midX - 14 * s, top + cardH / 2, midX + 14 * s, top + cardH / 2);
      canvas.add(0.5, (t) => stroke(arrow.d, arrow.len, t, pal.sub, 3 * s, 0.7));
      island(right, geo.margin + cardW + gap);
      break;
    }

    case "steps": {
      const headingBottom = drawHeading(canvas, geo, pal, scene.title ?? "流程", geo.contentTop + 60 * s);
      const items = (scene.steps && scene.steps.length > 0 ? scene.steps : scene.bullets ?? []).slice(0, 5);
      const rowH = Math.round(74 * s);
      const avail = geo.contentBottom - headingBottom - 80 * s;
      const gap = Math.min(230 * s, Math.max(rowH + 26 * s, avail / Math.max(1, items.length)));
      const startY = headingBottom + 80 * s + Math.max(0, (avail - gap * items.length) * 0.28);
      const cx = geo.margin + 40 * s;
      items.forEach((item, i) => {
        const cy = startY + i * gap;
        if (i < items.length - 1) {
          const conn = roughLine(canvas.rnd, cx, cy + 44 * s, cx, cy + gap - 44 * s, 1.2);
          canvas.add(0.4, (t) => stroke(conn.d, conn.len, t, pal.sub, 2.4 * s, 0.5));
        }
        const circle = roughCircle(canvas.rnd, cx, cy, 38 * s, 1.8);
        canvas.add(0.55, (t) => stroke(circle.d, circle.len, t, pal.accent, 3.2 * s));
        canvas.write({ text: String(i + 1), x: cx, y: cy + 14 * s, size: Math.round(38 * s), color: pal.accent, maxWidth: 80 * s, anchor: "middle", weight: 700 });
        canvas.write({
          text: item,
          x: cx + 76 * s,
          y: cy + 16 * s,
          size: Math.round(46 * s),
          color: ink,
          maxWidth: geo.contentW - 100 * s,
          lineHeight: 1.4,
        });
      });
      break;
    }

    case "quote": {
      const mark = roughPath(canvas.rnd, [
        [geo.margin + 8 * s, geo.contentTop + 190 * s],
        [geo.margin + 8 * s, geo.contentTop + 90 * s],
        [geo.margin + 96 * s, geo.contentTop + 90 * s],
      ], 2);
      canvas.add(0.6, (t) => stroke(mark.d, mark.len, t, pal.accent, 7 * s, 0.85));
      const text = scene.title || scene.narration;
      const size = Math.round(fitSize(text, 72 * s, geo.contentW * 0.9, 0.5));
      canvas.write({
        text,
        x: geo.width / 2,
        y: geo.contentTop + (geo.contentBottom - geo.contentTop) * 0.45,
        size,
        color: ink,
        maxWidth: geo.contentW * 0.9,
        anchor: "middle",
        lineHeight: 1.5,
        weight: 600,
      });
      if (scene.note) {
        canvas.write({
          text: `—— ${scene.note}`,
          x: geo.width / 2,
          y: geo.contentBottom - 70 * s,
          size: Math.round(38 * s),
          color: sub,
          maxWidth: geo.contentW * 0.8,
          anchor: "middle",
        });
      }
      break;
    }

    case "end": {
      const title = scene.title ?? "记住这一句";
      const size = Math.round(fitSize(title, 86 * s, geo.contentW, 0.55));
      const blockH = size * 1.3 + (scene.note ? 150 * s : 0);
      const y = blockTop(geo, blockH) + size * 0.9;
      canvas.write({ text: title, x: geo.width / 2, y, size, color: ink, maxWidth: geo.contentW, anchor: "middle", weight: 700, lineHeight: 1.3 });
      const w = Math.min(geo.contentW * 0.5, textWidth(title, size));
      const l1 = roughLine(canvas.rnd, geo.width / 2 - w / 2, y + 44 * s, geo.width / 2 + w / 2, y + 44 * s, 2);
      canvas.add(0.7, (t) => stroke(l1.d, l1.len, t, pal.accent, 6 * s));
      if (scene.note) {
        canvas.write({
          text: scene.note,
          x: geo.width / 2,
          y: y + 140 * s,
          size: Math.round(44 * s),
          color: sub,
          maxWidth: geo.contentW * 0.86,
          anchor: "middle",
          lineHeight: 1.5,
        });
      }
      break;
    }

    default: {
      const hasBullets = Boolean(scene.bullets && scene.bullets.length > 0);
      const headingBottom = scene.title
        ? drawHeading(canvas, geo, pal, scene.title, geo.contentTop + 60 * s)
        : geo.contentTop + 20 * s;

      if (hasBullets) {
        const bullets = (scene.bullets ?? []).slice(0, 6);
        const size = Math.round((bullets.length <= 3 ? 54 : bullets.length <= 5 ? 48 : 42) * s);
        const rows = bullets.map((b) => ({ text: b, lines: wrapText(b, size, geo.contentW - 80 * s) }));
        const heights = rows.map((r) => r.lines.length * size * 1.42);
        const avail = geo.contentBottom - headingBottom - 70 * s;
        const sum = heights.reduce((a, b) => a + b, 0);
        const gap = Math.min(110 * s, Math.max(40 * s, (avail - sum) / Math.max(1, rows.length - 1)));
        const blockH = sum + gap * Math.max(0, rows.length - 1);
        let y = headingBottom + 70 * s + Math.max(0, (avail - blockH) * 0.3) + size * 0.8;

        rows.forEach((row, i) => {
          const check = roughPath(canvas.rnd, [
            [geo.margin + 2 * s, y - 14 * s],
            [geo.margin + 14 * s, y - 2 * s],
            [geo.margin + 40 * s, y - 34 * s],
          ], 1.2);
          canvas.add(0.5, (t) => stroke(check.d, check.len, t, pal.accent, 4.2 * s));
          canvas.write({
            text: row.text,
            x: geo.margin + 66 * s,
            y,
            size,
            color: ink,
            maxWidth: geo.contentW - 80 * s,
            lineHeight: 1.42,
          });
          y += heights[i] + gap;
        });
      } else {
        // 纯口播页：把这句话当正文写出来，字号比字幕大一号
        const text = scene.narration;
        const size = Math.round(fitSize(text, 60 * s, geo.contentW, 0.62));
        const lines = wrapText(text, size, geo.contentW);
        const blockH = lines.length * size * 1.55;
        canvas.write({
          text,
          x: geo.margin,
          y: blockTop(geo, blockH) + size,
          size,
          color: ink,
          maxWidth: geo.contentW,
          lineHeight: 1.55,
        });
      }
      break;
    }
  }

  // 按权重排时间槽：后面的元素等前面的画完再落笔
  const totalWeight = canvas.parts.reduce((sum, part) => sum + part.weight, 0) || 1;
  let acc = 0;
  const body = canvas.parts
    .map((part) => {
      const start = (acc / totalWeight) * drawWindow * 0.55;
      acc += part.weight;
      const dur = Math.max(0.18, drawWindow * 0.45);
      return part.render(clamp01((p - start) / dur));
    })
    .join("");

  const caption = input.subtitle && sceneHasBody(scene) ? subtitleLayer(geo, pal, input.caption) : "";
  const actLabel = isActs ? `第 ${input.index + 1} 幕` : truncate(input.docTitle, 22);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<rect width="${width}" height="${height}" fill="${pal.paper}"/>
${gridLayer(geo, pal)}
<g font-family="${esc(pal.font)}">
  <text x="${geo.margin}" y="${geo.headerY}" font-size="${Math.round(30 * s)}" fill="${sub}" opacity="0.85" letter-spacing="1.5">${esc(actLabel)}</text>
  <text x="${geo.width - geo.margin}" y="${geo.headerY}" font-size="${Math.round(28 * s)}" fill="${sub}" opacity="0.7" text-anchor="end" letter-spacing="2">${kicker}</text>
</g>
<path d="M ${geo.margin} ${geo.ruleY} L ${geo.width - geo.margin} ${geo.ruleY}" stroke="${sub}" stroke-width="1.6" opacity="0.35"/>
${body}
${caption}
<text x="${geo.margin}" y="${geo.footerY}" font-size="${Math.round(24 * s)}" fill="${sub}" opacity="0.6" letter-spacing="1">MediaForge · 白板讲解</text>
<text x="${geo.width - geo.margin}" y="${geo.footerY}" font-size="${Math.round(24 * s)}" fill="${sub}" opacity="0.45" text-anchor="end">逐笔绘制 · 本地渲染</text>
</svg>`;
}

export function renderFrame(input: FrameInput): string {
  if (input.mode === "program") return programFrame(input);
  return strokeFrame(input);
}
