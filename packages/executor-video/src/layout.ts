/**
 * 排版尺子：不引字体文件，按字符类别估宽。
 * 中文按 1em、拉丁小写 0.52em、数字 0.56em 估，误差在 3% 以内，够用来断行和居中。
 */
export interface Geometry {
  width: number;
  height: number;
  /** 短边 / 1080，所有字号按它等比缩放 */
  scale: number;
  margin: number;
  contentW: number;
  headerY: number;
  ruleY: number;
  contentTop: number;
  contentBottom: number;
  subtitleTop: number;
  subtitleBottom: number;
  footerY: number;
  portrait: boolean;
}

export function geometry(width: number, height: number): Geometry {
  const short = Math.min(width, height);
  const scale = short / 1080;
  const portrait = height >= width;
  const margin = Math.round(short * 0.089);
  return {
    width,
    height,
    scale,
    margin,
    contentW: width - margin * 2,
    headerY: Math.round(height * 0.075),
    ruleY: Math.round(height * 0.096),
    contentTop: Math.round(height * 0.145),
    contentBottom: Math.round(height * (portrait ? 0.795 : 0.735)),
    subtitleTop: Math.round(height * (portrait ? 0.845 : 0.785)),
    subtitleBottom: Math.round(height * 0.925),
    footerY: Math.round(height * 0.955),
    portrait,
  };
}

const CJK_PUNCT = "、，。！？；：）】》」』”’,.!?;:)]}";

export function charWidth(ch: string, size: number): number {
  const code = ch.codePointAt(0) ?? 0;
  if (ch === " " || ch === "\u00a0") return size * 0.28;
  if (code >= 0x2e80 && code <= 0x9fff) return size;
  if (code >= 0xff01 && code <= 0xff60) return size;
  if (code >= 0x3000 && code <= 0x303f) return size;
  if (ch === "·" || ch === "•" || ch === "…") return size * 0.5;
  if (/[A-Z]/.test(ch)) return size * 0.62;
  if (/[a-z]/.test(ch)) return size * 0.52;
  if (/[0-9]/.test(ch)) return size * 0.56;
  return size * 0.5;
}

export function textWidth(text: string, size: number): number {
  let total = 0;
  for (const ch of text) total += charWidth(ch, size);
  return total;
}

/** 贪心断行：中文任意位置可断，拉丁优先在空格断，行首不放标点 */
export function wrapText(text: string, size: number, maxWidth: number): string[] {
  const out: string[] = [];
  for (const rawLine of String(text ?? "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      out.push("");
      continue;
    }
    let current = "";
    let width = 0;
    let lastSpace = -1;
    for (const ch of line) {
      const w = charWidth(ch, size);
      if (width + w > maxWidth && current.length > 0) {
        if (CJK_PUNCT.includes(ch)) {
          // 标点不落到下一行行首：把它挤进本行
          current += ch;
          out.push(current);
          current = "";
          width = 0;
          lastSpace = -1;
          continue;
        }
        const isLatin = /[A-Za-z0-9]/.test(ch);
        if (isLatin && lastSpace > 0) {
          out.push(current.slice(0, lastSpace).trimEnd());
          current = current.slice(lastSpace + 1);
          width = textWidth(current, size);
        } else {
          out.push(current.trimEnd());
          current = "";
          width = 0;
        }
        lastSpace = -1;
      }
      current += ch;
      width += w;
      if (ch === " ") lastSpace = current.length - 1;
    }
    if (current.trim()) out.push(current.trimEnd());
  }
  return out.length > 0 ? out : [""];
}

/** 把字号压到能放下为止（最多压到 62%） */
export function fitSize(text: string, size: number, maxWidth: number, minRatio = 0.62): number {
  if (textWidth(text, size) <= maxWidth) return size;
  const ratio = maxWidth / textWidth(text, size);
  return Math.max(size * minRatio, Math.floor(size * ratio));
}
