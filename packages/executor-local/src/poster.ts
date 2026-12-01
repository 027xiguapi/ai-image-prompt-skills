/**
 * 本机版式合成：把「用户产品图 + 选中版式的文案位」拼成一张真图。
 *
 * 用途：没接图生图模型时，二次创作不至于只回一张 mock 示意卡。
 * 它不做任何智能推断 —— 标题、卖点、配色都由调用方给，这里只负责排版与出图。
 */
import sharp from "sharp";

export interface PosterOptions {
  /** 产品图（任意格式，sharp 能解的都可以） */
  product: Buffer;
  /** 选中的案例图 / 参考图：虚化淡化后垫在文案背后，让成品带案例图的调性 */
  sourceImage?: Buffer;
  width?: number;
  height?: number;
  /** 左上角小字，例：EC-005 · 卖点标注图 */
  label?: string;
  title?: string;
  subtitle?: string;
  /** 3～5 条卖点，按顺序排在左栏 */
  points?: string[];
  /** 主色 / 点缀色，支持 #rrggbb 或中文色名 */
  primary?: string;
  accent?: string;
  footer?: string;
  note?: string;
}

export interface PosterResult {
  buffer: Buffer;
  width: number;
  height: number;
  mime: string;
}

const FONT = `"Microsoft YaHei","PingFang SC","Noto Sans CJK SC","Source Han Sans SC",sans-serif`;

/** 主题色只存中文名，这里给出常用的落地色值；缺省按 family 兜底 */
const HEX_BY_NAME: Record<string, string> = {
  柿子橙: "#C8602F",
  奶油白: "#F6EBDC",
  朱砂红: "#B03A2B",
  赭石: "#8C5A3C",
  勃艮第红: "#6E2231",
  芥末黄: "#D9A420",
  普鲁士蓝: "#1F3A5F",
  群青: "#2B3A8F",
  克莱因蓝: "#1B2FBE",
  墨黑: "#1F1B18",
  象牙白: "#FBF6EE",
  松石绿: "#2E6B57",
  珊瑚粉: "#E8836F",
  雾霾蓝: "#7E96B4",
};

const HEX_BY_FAMILY: Record<string, string> = {
  warm: "#C8602F",
  cool: "#2B3A8F",
  blue: "#1F3A5F",
  red: "#B03A2B",
  green: "#2E6B57",
  yellow: "#D9A420",
  purple: "#5B3A6E",
  neutral: "#F6EBDC",
  dark: "#241F1C",
};

export function paletteHex(input?: string, family?: string): string {
  const raw = (input ?? "").trim();
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw;
  if (raw && HEX_BY_NAME[raw]) return HEX_BY_NAME[raw];
  if (family && HEX_BY_FAMILY[family]) return HEX_BY_FAMILY[family];
  return HEX_BY_FAMILY.warm;
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function rgbToHex(rgb: [number, number, number]): string {
  return `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`;
}

/** t > 0 变亮，t < 0 变暗 */
function shift(hex: string, t: number): string {
  const [r, g, b] = hexToRgb(hex);
  const target = t > 0 ? 255 : 0;
  const k = Math.abs(t);
  return rgbToHex([r + (target - r) * k, g + (target - g) * k, b + (target - b) * k]);
}

function esc(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** 按字数折行（中文按字、英文按词粗切），保留原文里的换行 */
function wrap(text: string, maxChars: number, maxLines = 4): string[] {
  const out: string[] = [];
  for (const para of String(text ?? "").split(/\r?\n/)) {
    let line = "";
    for (const ch of para) {
      if (line.length >= maxChars) {
        out.push(line);
        line = "";
      }
      line += ch;
      if (out.length >= maxLines) break;
    }
    if (out.length >= maxLines) break;
    if (line) out.push(line);
  }
  return out.slice(0, maxLines);
}

/**
 * 按可用宽度给一段文字定字号与每行字数：
 * 先保证「行数上限内能均匀折行」，再退而求其次缩字号。
 */
function fitBlock(text: string, width: number, maxSize: number, minSize: number, lines = 2) {
  const len = [...String(text ?? "")].length || 1;
  const per = Math.ceil(len / Math.max(1, lines));
  let size = maxSize;
  while (size > minSize && Math.floor(width / size) < per) size -= 1;
  const cap = Math.max(2, Math.floor(width / size));
  return { size, maxChars: Math.max(2, Math.min(cap, per)) };
}

/**
 * 合成一张「版式 + 产品图」的成品图。
 * 版式规则写死在这里（左文案 / 右产品 / 底部色带），换版式靠参数，不靠分支。
 */
export async function composeLayoutPoster(opts: PosterOptions): Promise<PosterResult> {
  const W = Math.max(320, Math.round(opts.width ?? 1024));
  const H = Math.max(320, Math.round(opts.height ?? 1024));
  const k = W / 1024;

  const primary = paletteHex(opts.primary);
  const accent = paletteHex(opts.accent, "neutral");
  const deep = shift(primary, -0.32);
  const paper = shift(accent, 0.55);
  const ink = "#231E1A";
  const muted = "#7C6B5D";

  const padX = Math.round(66 * k);
  const cardX = Math.round(W * 0.43);
  const cardY = Math.round(H * 0.1);
  const cardW = Math.round(W - cardX - W * 0.06);
  const cardH = Math.round(H * 0.74);
  const footY = Math.round(H * 0.87);
  const colW = cardX - padX - Math.round(22 * k);

  // ---- 左栏文案 ----
  const labelSize = Math.round(20 * k);
  const titleFit = fitBlock(opts.title || "你的产品", colW, Math.round(56 * k), Math.round(34 * k), 2);
  const subFit = fitBlock(opts.subtitle || "", colW, Math.round(25 * k), Math.round(17 * k), 1);
  const titleSize = titleFit.size;
  const subSize = subFit.size;
  const pointSize = Math.round(26 * k);

  const titleLines = wrap(opts.title || "你的产品", titleFit.maxChars, 2);
  const subLines = wrap(opts.subtitle || "", subFit.maxChars, 2);
  const points = (opts.points ?? []).filter((p) => p.trim()).slice(0, 5);

  let cursor = Math.round(H * 0.09);
  const labelY = cursor;
  cursor += Math.round(46 * k);

  const titleBlocks = titleLines.map((line, i) => {
    const y = cursor + titleSize * 0.86 + i * titleSize * 1.28;
    return `<text x="${padX}" y="${y.toFixed(1)}" font-family='${FONT}' font-size="${titleSize}" font-weight="800" fill="${deep}" letter-spacing="0.5">${esc(line)}</text>`;
  });
  cursor += titleLines.length * titleSize * 1.28 + Math.round(6 * k);

  const subBlocks = subLines.map((line, i) => {
    const y = cursor + subSize * 0.9 + i * subSize * 1.5;
    return `<text x="${padX}" y="${y.toFixed(1)}" font-family='${FONT}' font-size="${subSize}" fill="${muted}">${esc(line)}</text>`;
  });
  cursor += subLines.length * subSize * 1.5 + Math.round(26 * k);

  const rule = `<rect x="${padX}" y="${cursor}" width="${Math.round(64 * k)}" height="${Math.round(4 * k)}" rx="${Math.round(2 * k)}" fill="${primary}"/>`;
  cursor += Math.round(44 * k);

  const pointBlocks: string[] = [];
  if (points.length) {
    const pointW = colW - Math.round(28 * k);
    for (const p of points) {
      const fit = fitBlock(p, pointW, pointSize, Math.round(18 * k), 1);
      const lines = wrap(p, fit.maxChars, 2);
      const cx = padX + Math.round(9 * k);
      const cy = cursor - Math.round(fit.size * 0.3);
      pointBlocks.push(`<circle cx="${cx}" cy="${cy}" r="${Math.round(6.5 * k)}" fill="${primary}"/>`);
      lines.forEach((line, i) => {
        const y = cursor + i * fit.size * 1.42;
        pointBlocks.push(
          `<text x="${padX + Math.round(28 * k)}" y="${y.toFixed(1)}" font-family='${FONT}' font-size="${fit.size}" fill="${ink}">${esc(line)}</text>`,
        );
      });
      cursor += lines.length * fit.size * 1.42 + Math.round(20 * k);
    }
  } else {
    pointBlocks.push(
      `<text x="${padX}" y="${cursor}" font-family='${FONT}' font-size="${Math.round(22 * k)}" fill="${muted}">在右侧补 3～5 条卖点，成品会更像真海报。</text>`,
    );
  }

  // ---- 背景分两层：纸纹底 +（可选）案例图氛围 + 前景卡片/文案/色带 ----
  const defs = `
  <defs>
    <linearGradient id="paper" x1="0" y1="0" x2="0.4" y2="1">
      <stop offset="0" stop-color="${paper}"/>
      <stop offset="1" stop-color="${shift(paper, -0.08)}"/>
    </linearGradient>
    <linearGradient id="band" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${primary}"/>
      <stop offset="1" stop-color="${shift(primary, -0.18)}"/>
    </linearGradient>
  </defs>`;

  // 纸纹底：案例图会垫在它上面、前景之下
  const underlay = `${defs}
  <rect width="${W}" height="${H}" fill="url(#paper)"/>
  <circle cx="${Math.round(W * 0.12)}" cy="${Math.round(H * 0.02)}" r="${Math.round(W * 0.22)}" fill="${shift(accent, 0.5)}" opacity="0.55"/>`;

  // 前景：卡片、文案、底部色带，压在案例图之上保证清晰可读
  const overlay = `<defs>
    <linearGradient id="band" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${primary}"/>
      <stop offset="1" stop-color="${shift(primary, -0.18)}"/>
    </linearGradient>
  </defs>
  <rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="${Math.round(26 * k)}" fill="#ffffff" stroke="${shift(accent, -0.16)}" stroke-width="${Math.max(1, Math.round(1.5 * k))}"/>
  <rect x="${padX}" y="${labelY - Math.round(26 * k)}" width="${Math.round(10 * k)}" height="${Math.round(26 * k)}" rx="${Math.round(3 * k)}" fill="${primary}"/>
  <text x="${padX + Math.round(20 * k)}" y="${labelY}" font-family='${FONT}' font-size="${labelSize}" fill="${muted}" letter-spacing="${(1.2 * k).toFixed(1)}">${esc(opts.label ?? "版式合成")}</text>
  ${titleBlocks.join("")}
  ${subBlocks.join("")}
  ${rule}
  ${pointBlocks.join("")}
  <rect x="0" y="${footY}" width="${W}" height="${H - footY}" fill="url(#band)"/>
  <text x="${padX}" y="${footY + Math.round((H - footY) * 0.58)}" font-family='${FONT}' font-size="${Math.round(30 * k)}" font-weight="700" fill="#ffffff">${esc(opts.footer ?? "MediaForge · 本机版式合成")}</text>
  <text x="${W - padX}" y="${footY + Math.round((H - footY) * 0.58)}" text-anchor="end" font-family='${FONT}' font-size="${Math.round(20 * k)}" fill="#ffffff" opacity="0.78">${esc(opts.note ?? "")}</text>`;

  const svgWrap = (inner: string) =>
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${inner}</svg>`);

  let base = await sharp(svgWrap(underlay)).png().toBuffer();

  // 案例图氛围：等比裁满画布、强虚化 + 低透明度，只留色调与构图感，不干扰文字
  if (opts.sourceImage) {
    const mood = await sharp(opts.sourceImage)
      .rotate()
      .resize(W, H, { fit: "cover" })
      .blur(Math.max(18, Math.round(34 * k)))
      .modulate({ brightness: 1.12, saturation: 0.85 })
      .ensureAlpha(0.16)
      .png()
      .toBuffer();
    base = await sharp(base).composite([{ input: mood, left: 0, top: 0 }]).png().toBuffer();
  }

  base = await sharp(base).composite([{ input: svgWrap(overlay), left: 0, top: 0 }]).png().toBuffer();

  // ---- 产品图：等比缩进卡片里，居中贴上去 ----
  const innerPad = Math.round(30 * k);
  const boxW = Math.max(40, cardW - innerPad * 2);
  const boxH = Math.max(40, cardH - innerPad * 2);
  const fitted = await sharp(opts.product)
    .rotate()
    .flatten({ background: "#ffffff" })
    .resize(boxW, boxH, { fit: "inside", withoutEnlargement: false })
    .png()
    .toBuffer({ resolveWithObject: true });

  const left = cardX + Math.round((cardW - fitted.info.width) / 2);
  const top = cardY + Math.round((cardH - fitted.info.height) / 2);

  const buffer = await sharp(base)
    .composite([{ input: fitted.data, left: Math.max(0, left), top: Math.max(0, top) }])
    .png()
    .toBuffer();

  return { buffer, width: W, height: H, mime: "image/png" };
}
