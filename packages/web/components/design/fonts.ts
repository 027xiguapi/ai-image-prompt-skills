"use client";

export interface FontOption {
  family: string;
  label: string;
  url?: string;
  builtin?: boolean;
}

const STORAGE_KEY = "mf:design:fonts";
const VFE_FONTS = "/design-assets/vue-fabric-editor/fonts";

/** 常用字体；具体能否渲染取决于用户系统，识别不到时浏览器会回退。 */
export const BUILTIN_FONTS: FontOption[] = [
  { family: "Microsoft YaHei, PingFang SC, Source Han Sans SC, sans-serif", label: "微软雅黑 / 苹方", builtin: true },
  { family: "SimSun, Songti SC, serif", label: "宋体", builtin: true },
  { family: "SimHei, Heiti SC, sans-serif", label: "黑体", builtin: true },
  { family: "KaiTi, STKaiti, serif", label: "楷体", builtin: true },
  { family: "Arial, Helvetica, sans-serif", label: "Arial", builtin: true },
  { family: "Georgia, serif", label: "Georgia", builtin: true },
  { family: "Times New Roman, serif", label: "Times New Roman", builtin: true },
  { family: "Courier New, monospace", label: "Courier New", builtin: true },
  { family: "Impact, sans-serif", label: "Impact", builtin: true },
  // 来自 vue-fabric-editor（MIT）的中文字体，按需通过 FontFace 加载
  { family: "汉体", label: "汉体（内置）", url: `${VFE_FONTS}/汉体.ttf`, builtin: true },
  { family: "华康金刚黑", label: "华康金刚黑（内置）", url: `${VFE_FONTS}/华康金刚黑.ttf`, builtin: true },
];

export function loadCustomFonts(): FontOption[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as FontOption[];
    return Array.isArray(list) ? list.filter((f) => f.family && f.url) : [];
  } catch {
    return [];
  }
}

export function saveCustomFonts(list: FontOption[]) {
  try {
    // 本地 blob: URL 只在当前会话有效，不写入持久化，避免下次启动加载失败
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list.filter((f) => f.url && !f.url.startsWith("blob:"))));
  } catch {
    /* 隐私模式下忽略 */
  }
}

export async function ensureFontLoaded(font: FontOption): Promise<void> {
  if (!font.url || typeof document === "undefined") return;
  const family = font.family;
  if (document.fonts.check(`16px "${family}"`)) return;
  const face = new FontFace(family, `url(${font.url})`);
  await face.load();
  document.fonts.add(face);
}

export function allFonts(custom: FontOption[]): FontOption[] {
  return [...BUILTIN_FONTS, ...custom];
}
