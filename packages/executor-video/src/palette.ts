/**
 * 画板配色：风格条目（VS-xxx）在 catalog 里声明的 `video` 字段，缺项走这里兜底。
 * 执行器不认识编号，只认识颜色；编号到颜色的映射由编排层完成。
 */
export interface Palette {
  paper: string;
  ink: string;
  accent: string;
  sub: string;
  grid: "none" | "dots" | "grid" | "chalk";
  gridColor: string;
  font: string;
}

export const DEFAULT_PALETTE: Palette = {
  paper: "#f7f3e9",
  ink: "#2f2a26",
  accent: "#c0553a",
  sub: "#6b6259",
  grid: "dots",
  gridColor: "#d8cfbd",
  font: "LXGW WenKai, Microsoft YaHei, Noto Sans SC, PingFang SC, sans-serif",
};

/** 深色纸底要把叠色反过来：字幕底板、底纹透明度都得跟着变 */
export function isDark(paper: string): boolean {
  const hex = paper.replace("#", "");
  if (hex.length !== 6) return false;
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b < 128;
}

export function normalizePalette(raw: unknown): Palette {
  const src = (raw ?? {}) as Partial<Palette>;
  const grid = src.grid === "dots" || src.grid === "grid" || src.grid === "chalk" || src.grid === "none" ? src.grid : DEFAULT_PALETTE.grid;
  return {
    paper: src.paper ?? DEFAULT_PALETTE.paper,
    ink: src.ink ?? DEFAULT_PALETTE.ink,
    accent: src.accent ?? DEFAULT_PALETTE.accent,
    sub: src.sub ?? DEFAULT_PALETTE.sub,
    grid,
    gridColor: src.gridColor ?? DEFAULT_PALETTE.gridColor,
    font: src.font ?? DEFAULT_PALETTE.font,
  };
}
