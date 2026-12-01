/**
 * 程序动画引擎：知识图形 / 流程卡片 / 关系图。
 *
 * 与逐笔引擎的区别不在"好不好看"，而在"怎么出现"：
 *   - 逐笔：同一张画布按语义顺序落墨，已画内容保留，适合故事与讲解
 *   - 程序：独立卡片、箭头、文字各自滑入 / 淡入，精确、可复用，适合流程与对比
 *
 * 这里不做手抖、不做笔迹，元素位置是算出来的；同一份分镜两次渲染像素一致。
 */
import { geometry, wrapText, fitSize, textWidth, type Geometry } from "./layout.ts";
import { isDark, type Palette } from "./palette.ts";
import { cameraTransform, clamp01, easeOutCubic, esc, gridLayer, paperTexture, plainText } from "./draw.ts";
import type { FrameInput } from "./frame.ts";

interface Element {
  weight: number;
  build: (t: number) => string;
}

class Board {
  elements: Element[] = [];
  font: string;

  constructor(font: string) {
    this.font = font;
  }

  push(weight: number, build: (t: number) => string): void {
    this.elements.push({ weight, build });
  }
}

const SURFACE = (pal: Palette) => (isDark(pal.paper) ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.94)");
const HAIRLINE = (pal: Palette) => (isDark(pal.paper) ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.09)");

interface CardOptions {
  x: number;
  y: number;
  w: number;
  h?: number;
  title?: string;
  badge?: string;
  items?: string[];
  size?: number;
}

/** 卡片自然高度：内容多高就多高，不留大片空白 */
function cardHeight(geo: Geometry, opts: CardOptions): number {
  const s = geo.scale;
  const bodySize = opts.size ?? Math.round(40 * s);
  const padY = 34 * s;
  const headerH = opts.title ? bodySize * 1.9 : 0;
  const itemsH = (opts.items ?? []).reduce((sum, item) => {
    const lines = wrapText(item, bodySize, opts.w - 86 * s);
    return sum + lines.length * bodySize * 1.45 + 14 * s;
  }, 0);
  return Math.max(130 * s, padY * 2 + headerH + itemsH);
}

function card(board: Board, pal: Palette, geo: Geometry, opts: CardOptions): number {
  const { x, y, w } = opts;
  const s = geo.scale;
  const bodySize = opts.size ?? Math.round(40 * s);
  const h = opts.h ?? cardHeight(geo, opts);
  const radius = 20 * s;
  const padY = 34 * s;
  let cursor = y + padY + bodySize;
  let body = "";

  if (opts.title) {
    body += plainText({
      text: opts.title,
      x: x + 34 * s,
      y: cursor,
      size: Math.round(bodySize * 1.12),
      color: pal.ink,
      maxWidth: w - 120 * s,
      weight: 600,
      font: board.font,
    }).svg;
    cursor += bodySize * 1.55;
  }
  if (opts.badge) {
    body += `<circle cx="${x + w - 42 * s}" cy="${y + 44 * s}" r="${23 * s}" fill="${pal.accent}" opacity="0.13"/>`;
    body += `<text x="${x + w - 42 * s}" y="${y + 52 * s}" text-anchor="middle" font-family="${esc(board.font)}" font-size="${Math.round(25 * s)}" font-weight="700" fill="${pal.accent}">${esc(opts.badge)}</text>`;
  }
  for (const item of (opts.items ?? []).slice(0, 5)) {
    const lines = wrapText(item, bodySize, w - 86 * s);
    body += `<circle cx="${x + 38 * s}" cy="${cursor - 12 * s}" r="${4.5 * s}" fill="${pal.accent}" opacity="0.85"/>`;
    body += plainText({
      text: item,
      x: x + 58 * s,
      y: cursor,
      size: bodySize,
      color: pal.ink,
      maxWidth: w - 86 * s,
      lineHeight: 1.45,
      font: board.font,
      opacity: 0.92,
    }).svg;
    cursor += lines.length * bodySize * 1.45 + 14 * s;
  }

  board.push(1.1, (t) => {
    const e = easeOutCubic(t);
    const dy = (1 - e) * 26 * s;
    return `<g opacity="${e.toFixed(3)}" transform="translate(0 ${dy.toFixed(1)})">
  <rect x="${x}" y="${y}" width="${w}" height="${h.toFixed(1)}" rx="${radius}" fill="${SURFACE(pal)}" stroke="${HAIRLINE(pal)}" stroke-width="1.4"/>
  <rect x="${x}" y="${y + 16 * s}" width="${4 * s}" height="${Math.max(20, h - 32 * s).toFixed(1)}" rx="${2 * s}" fill="${pal.accent}" opacity="0.85"/>
  ${body}
</g>`;
  });
  return h;
}

function arrow(board: Board, pal: Palette, geo: Geometry, x1: number, y: number, x2: number): void {
  const s = geo.scale;
  const head = 13 * s;
  board.push(0.45, (t) => {
    const e = easeOutCubic(t);
    const end = x1 + (x2 - x1) * e;
    return `<g opacity="${e.toFixed(2)}">
  <path d="M ${x1} ${y} L ${end} ${y}" stroke="${pal.sub}" stroke-width="${2.6 * s}" stroke-linecap="round" opacity="0.65"/>
  <path d="M ${end} ${y} L ${end - head} ${y - head * 0.68} L ${end - head} ${y + head * 0.68} Z" fill="${pal.sub}" opacity="0.65"/>
</g>`;
  });
}

function heading(board: Board, pal: Palette, geo: Geometry, text: string, size: number): void {
  const s = geo.scale;
  board.push(0.7, (t) => {
    const e = easeOutCubic(t);
    return `<g opacity="${e.toFixed(3)}" transform="translate(0 ${((1 - e) * 14 * s).toFixed(1)})">
  ${plainText({ text, x: geo.margin, y: geo.contentTop + 52 * s, size, color: pal.ink, maxWidth: geo.contentW, weight: 600, font: board.font }).svg}
</g>`;
  });
}

function programFrame(input: FrameInput): string {
  const { scene, palette: pal, width, height } = input;
  const geo = geometry(width, height);
  const board = new Board(pal.font);
  const s = geo.scale;
  const p = clamp01(input.progress);
  const drawWindow = Math.max(0.3, input.drawRatio);
  const kicker = `${String(input.index + 1).padStart(2, "0")} / ${String(input.total).padStart(2, "0")}`;
  const titleSize = Math.round(62 * s);

  switch (scene.kind) {
    case "title": {
      const title = scene.title || input.docTitle;
      const size = Math.round(fitSize(title, 104 * s, geo.contentW, 0.5));
      const blockH = size * 1.3 + (scene.narration ? 170 * s : 0);
      const y = geo.contentTop + Math.max(0, (geo.contentBottom - geo.contentTop - blockH) * 0.4) + size * 0.9;
      board.push(1.2, (t) => {
        const e = easeOutCubic(t);
        return `<g opacity="${e.toFixed(3)}" transform="translate(0 ${((1 - e) * 20 * s).toFixed(1)})">
  <rect x="${geo.margin}" y="${y - size * 0.9}" width="${8 * s}" height="${size * 1.12}" rx="${4 * s}" fill="${pal.accent}"/>
  ${plainText({ text: title, x: geo.margin + 36 * s, y, size, color: pal.ink, maxWidth: geo.contentW - 44 * s, weight: 700, lineHeight: 1.28, font: board.font }).svg}
</g>`;
      });
      if (scene.narration) {
        board.push(0.8, (t) => {
          const e = easeOutCubic(t);
          return `<g opacity="${(e * 0.86).toFixed(3)}" transform="translate(0 ${((1 - e) * 18 * s).toFixed(1)})">
  ${plainText({ text: scene.narration, x: geo.margin + 36 * s, y: y + 120 * s, size: Math.round(42 * s), color: pal.ink, maxWidth: geo.contentW - 70 * s, lineHeight: 1.55, font: board.font }).svg}
</g>`;
        });
      }
      break;
    }

    case "steps": {
      const items = (scene.steps && scene.steps.length > 0 ? scene.steps : scene.bullets ?? []).slice(0, 5);
      heading(board, pal, geo, scene.title ?? "流程", titleSize);
      const top = geo.contentTop + 108 * s;
      const gap = 46 * s;
      const cardW = (geo.contentW - gap * (items.length - 1)) / Math.max(1, items.length);
      const bodySize = Math.round((items.length >= 5 ? 36 : 44) * s);
      const heights = items.map((item) => cardHeight(geo, { x: 0, y: 0, w: cardW, items: [item], size: bodySize }));
      const cardH = Math.min(Math.max(Math.max(...heights), 176 * s), geo.contentBottom - top - 10 * s);
      const startY = top + Math.max(0, (geo.contentBottom - top - cardH) * 0.42);
      items.forEach((item, i) => {
        const x = geo.margin + i * (cardW + gap);
        card(board, pal, geo, { x, y: startY, w: cardW, h: cardH, items: [item], size: bodySize, badge: `0${i + 1}` });
        if (i < items.length - 1) arrow(board, pal, geo, x + cardW + 5 * s, startY + cardH / 2, x + cardW + gap - 5 * s);
      });
      break;
    }

    case "compare":
    case "islands": {
      const headingText = scene.title ?? (scene.kind === "islands" ? "两个语义岛" : "对比");
      heading(board, pal, geo, headingText, titleSize);
      const top = geo.contentTop + 108 * s;
      const gap = 40 * s;
      const cardW = (geo.contentW - gap) / 2;
      const bodySize = Math.round(40 * s);
      const left = scene.left ?? { title: "A", items: [] };
      const right = scene.right ?? { title: "B", items: [] };
      const h = Math.min(
        Math.max(
          cardHeight(geo, { x: 0, y: 0, w: cardW, title: left.title, items: left.items, size: bodySize }),
          cardHeight(geo, { x: 0, y: 0, w: cardW, title: right.title, items: right.items, size: bodySize }),
        ),
        geo.contentBottom - top - 10 * s,
      );
      const startY = top + Math.max(0, (geo.contentBottom - top - h) * 0.3);
      card(board, pal, geo, { x: geo.margin, y: startY, w: cardW, h, title: left.title, items: left.items, size: bodySize });
      card(board, pal, geo, { x: geo.margin + cardW + gap, y: startY, w: cardW, h, title: right.title, items: right.items, size: bodySize });
      break;
    }

    case "formula": {
      heading(board, pal, geo, scene.title ?? "结论", titleSize);
      const formula = scene.formula || scene.narration;
      const size = Math.round(fitSize(formula, 108 * s, geo.contentW * 0.86, 0.45));
      const cy = geo.contentTop + 108 * s + (geo.contentBottom - geo.contentTop - 108 * s) * 0.42;
      const panelW = Math.min(geo.contentW, textWidth(formula, size) + 140 * s);
      const panelH = size * 2.2;
      board.push(1.1, (t) => {
        const e = easeOutCubic(t);
        return `<g opacity="${e.toFixed(3)}" transform="translate(0 ${((1 - e) * 24 * s).toFixed(1)})">
  <rect x="${(geo.width - panelW) / 2}" y="${(cy - size * 1.35).toFixed(1)}" width="${panelW}" height="${panelH}" rx="${22 * s}" fill="${isDark(pal.paper) ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.035)"}" stroke="${pal.accent}" stroke-opacity="0.35" stroke-width="1.6"/>
  ${plainText({ text: formula, x: geo.width / 2, y: cy, size, color: pal.accent, maxWidth: geo.contentW * 0.86, anchor: "middle", weight: 700, font: board.font }).svg}
</g>`;
      });
      if (scene.note) {
        const note = scene.note;
        board.push(0.5, (t) => `<g opacity="${(easeOutCubic(t) * 0.9).toFixed(2)}">${plainText({ text: note, x: geo.width / 2, y: cy + size * 1.55, size: Math.round(40 * s), color: pal.sub, maxWidth: geo.contentW * 0.8, anchor: "middle", font: board.font }).svg}</g>`);
      }
      break;
    }

    case "quote": {
      const text = scene.title || scene.narration;
      const size = Math.round(fitSize(text, 76 * s, geo.contentW * 0.86, 0.5));
      const cy = geo.contentTop + (geo.contentBottom - geo.contentTop) * 0.45;
      board.push(1.1, (t) => {
        const e = easeOutCubic(t);
        return `<g opacity="${e.toFixed(3)}" transform="translate(0 ${((1 - e) * 22 * s).toFixed(1)})">
  <rect x="${geo.margin}" y="${cy - size * 1.1}" width="${6 * s}" height="${size * 1.6}" rx="${3 * s}" fill="${pal.accent}"/>
  ${plainText({ text, x: geo.margin + 40 * s, y: cy, size, color: pal.ink, maxWidth: geo.contentW - 60 * s, lineHeight: 1.5, weight: 600, font: board.font }).svg}
</g>`;
      });
      if (scene.note) {
        board.push(0.5, (t) => `<g opacity="${(easeOutCubic(t) * 0.85).toFixed(2)}">${plainText({ text: `—— ${scene.note}`, x: geo.margin + 40 * s, y: cy + size * 1.9, size: Math.round(38 * s), color: pal.sub, maxWidth: geo.contentW * 0.8, font: board.font }).svg}</g>`);
      }
      break;
    }

    case "end": {
      const title = scene.title ?? "记住这一句";
      const size = Math.round(fitSize(title, 92 * s, geo.contentW, 0.55));
      const y = geo.contentTop + (geo.contentBottom - geo.contentTop) * 0.42;
      board.push(1.1, (t) => {
        const e = easeOutCubic(t);
        return `<g opacity="${e.toFixed(3)}" transform="translate(0 ${((1 - e) * 22 * s).toFixed(1)})">
  ${plainText({ text: title, x: geo.width / 2, y, size, color: pal.ink, maxWidth: geo.contentW, anchor: "middle", weight: 700, lineHeight: 1.3, font: board.font }).svg}
  <rect x="${geo.width / 2 - 60 * s}" y="${y + 34 * s}" width="${120 * s}" height="${5 * s}" rx="${2.5 * s}" fill="${pal.accent}"/>
  ${scene.note ? plainText({ text: scene.note, x: geo.width / 2, y: y + 120 * s, size: Math.round(44 * s), color: pal.sub, maxWidth: geo.contentW * 0.86, anchor: "middle", lineHeight: 1.5, font: board.font }).svg : ""}
</g>`;
      });
      break;
    }

    default: {
      const hasBullets = Boolean(scene.bullets && scene.bullets.length > 0);
      const headingText = scene.title;
      if (headingText) heading(board, pal, geo, headingText, titleSize);
      if (!hasBullets) {
        const text = scene.narration;
        const size = Math.round(fitSize(text, 56 * s, geo.contentW, 0.6));
        const y = geo.contentTop + (headingText ? 170 : 120) * s;
        board.push(1, (t) => {
          const e = easeOutCubic(t);
          return `<g opacity="${e.toFixed(3)}">${plainText({ text, x: geo.margin, y, size, color: pal.ink, maxWidth: geo.contentW, lineHeight: 1.6, font: board.font }).svg}</g>`;
        });
        break;
      }
      const bullets = (scene.bullets ?? []).slice(0, 6);
      const bodySize = Math.round(42 * s);
      const top = geo.contentTop + (headingText ? 104 : 56) * s;
      const columns = bullets.length >= 4 ? 2 : 1;
      const gap = 24 * s;
      const cardW = (geo.contentW - gap * (columns - 1)) / columns;
      const heights = bullets.map((item) => cardHeight(geo, { x: 0, y: 0, w: cardW, items: [item], size: bodySize }));
      let y = top;
      if (columns === 1) {
        const total = heights.reduce((a, b) => a + b, 0) + gap * (bullets.length - 1);
        y = top + Math.max(0, (geo.contentBottom - top - total) * 0.28);
        bullets.forEach((item, i) => {
          card(board, pal, geo, { x: geo.margin, y, w: cardW, h: heights[i], items: [item], size: bodySize });
          y += heights[i] + gap;
        });
      } else {
        const rows = Math.ceil(bullets.length / 2);
        const rowH: number[] = [];
        for (let r = 0; r < rows; r++) rowH.push(Math.max(heights[r * 2] ?? 0, heights[r * 2 + 1] ?? 0));
        const total = rowH.reduce((a, b) => a + b, 0) + gap * (rows - 1);
        y = top + Math.max(0, (geo.contentBottom - top - total) * 0.28);
        bullets.forEach((item, i) => {
          const r = Math.floor(i / 2);
          const c = i % 2;
          const yy = y + rowH.slice(0, r).reduce((a, b) => a + b, 0) + gap * r;
          card(board, pal, geo, { x: geo.margin + c * (cardW + gap), y: yy, w: cardW, h: rowH[r], items: [item], size: bodySize });
        });
      }
      break;
    }
  }

  const totalWeight = board.elements.reduce((sum, el) => sum + el.weight, 0) || 1;
  let acc = 0;
  const body = board.elements
    .map((el) => {
      const start = (acc / totalWeight) * drawWindow * 0.55;
      acc += el.weight;
      const dur = Math.max(0.22, drawWindow * 0.45);
      return el.build(clamp01((p - start) / dur));
    })
    .join("");

  const captionText = input.caption.trim();
  const hasBody = Boolean(scene.bullets?.length || scene.formula || scene.steps?.length || scene.left || scene.right);
  const caption =
    input.subtitle && hasBody && captionText
      ? (() => {
          const size = Math.round(fitSize(captionText, 36 * s, geo.contentW - 140 * s, 0.72));
          const lines = wrapText(captionText, size, geo.contentW - 140 * s).slice(0, 2);
          const plateH = lines.length * size * 1.4 + 26 * s;
          const top = geo.subtitleBottom - plateH;
          const w = Math.min(geo.contentW + 52, Math.max(...lines.map((l) => textWidth(l, size))) + 90 * s);
          const x = (geo.width - w) / 2;
          let svg = `<rect x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${w.toFixed(1)}" height="${plateH.toFixed(1)}" rx="${Math.round(14 * s)}" fill="${isDark(pal.paper) ? "rgba(0,0,0,0.45)" : "rgba(255,255,255,0.92)"}" stroke="${pal.sub}" stroke-opacity="0.18" stroke-width="1.2"/>`;
          lines.forEach((line, i) => {
            svg += `<text x="${geo.width / 2}" y="${(top + 18 * s + size + i * size * 1.4).toFixed(1)}" text-anchor="middle" font-family="${esc(pal.font)}" font-size="${size}" font-weight="500" fill="${pal.ink}" opacity="0.92">${esc(line)}</text>`;
          });
          return svg;
        })()
      : "";

  // 程序动画不做手抖，但底子仍是同一张纸：颗粒 + 压角 + 会呼吸的底纹
  const camera = cameraTransform(input.camera ?? "static", p, geo);
  const bodyGroup = camera ? `<g transform="${camera}">${body}</g>` : body;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<rect width="${width}" height="${height}" fill="${pal.paper}"/>
${paperTexture(geo, pal, input.seed)}
${gridLayer(geo, pal, p)}
<g font-family="${esc(pal.font)}">
  <rect x="${geo.margin}" y="${geo.headerY - 20 * s}" width="${16 * s}" height="${16 * s}" rx="${4 * s}" fill="${pal.accent}" opacity="0.9"/>
  <text x="${geo.margin + 30 * s}" y="${geo.headerY}" font-size="${Math.round(28 * s)}" fill="${pal.sub}" letter-spacing="1.2">${esc(input.docTitle)}</text>
  <text x="${geo.width - geo.margin}" y="${geo.headerY}" font-size="${Math.round(26 * s)}" fill="${pal.sub}" opacity="0.7" text-anchor="end" letter-spacing="2">${kicker}</text>
</g>
${bodyGroup}
${caption}
<text x="${geo.margin}" y="${geo.footerY}" font-size="${Math.round(22 * s)}" fill="${pal.sub}" opacity="0.55" letter-spacing="1">MediaForge · 程序动画</text>
</svg>`;
}

export { programFrame };
