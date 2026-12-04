/**
 * 17 组「光型 × 电影参考」数据。
 * 与主站 packages/web/lib/relight-stills.ts、lighting.ts 一一对应：
 *   - 主画面 = /relight/skills/<id>.webp（同一人像的 17 种重打光）
 *   - 参考卡 = /relight/stills/<id>.webp（该光型取自的真实电影剧照）
 */

export type Clip = {
  id: string;
  /** 光型中文名 */
  name: string;
  /** 光型英文名 */
  en: string;
  /** 参考电影片名 */
  film: string;
  /** 年份，部分素材缺失 */
  year: number | null;
  /** 导演 / 摄影指导署名（参考视频里的 "2026 · Hoyte van Hoytema" 位） */
  by: string;
};

export const CLIPS: Clip[] = [
  { id: "rembrandt", name: "伦勃朗光", en: "Rembrandt", film: "路德维希", year: 1972, by: "Luchino Visconti" },
  { id: "butterfly", name: "蝴蝶光", en: "Butterfly", film: "情书", year: 1995, by: "Shunji Iwai" },
  { id: "loop", name: "环状光", en: "Loop lighting", film: "傲慢与偏见", year: 2005, by: "Joe Wright" },
  { id: "split", name: "分割光", en: "Split", film: "宿敌", year: 2013, by: "Denis Villeneuve" },
  { id: "clamshell", name: "蛤壳光", en: "Clamshell", film: "饮食男女", year: 1994, by: "Ang Lee" },
  { id: "broad", name: "宽光", en: "Broad", film: "席德与南希", year: 1986, by: "Roger Deakins" },
  { id: "short", name: "窄光", en: "Short", film: "罗斯玛丽的婴儿", year: 1968, by: "Roman Polanski" },
  { id: "top", name: "顶光", en: "Top", film: "不散", year: 2003, by: "Tsai Ming-liang" },
  { id: "rim", name: "侧逆光 / 轮廓光", en: "Rim", film: "决斗的人", year: 1977, by: "Ridley Scott" },
  { id: "window", name: "自然窗光", en: "Window", film: "秋刀鱼之味", year: 1962, by: "Yasujiro Ozu" },
  { id: "sunset", name: "日落逆光", en: "Sunset", film: "歌声不绝", year: 2017, by: "Terrence Malick" },
  { id: "lowkey", name: "低调侧光", en: "Low key", film: "异形3", year: 1992, by: "David Fincher" },
  { id: "neon", name: "夜景冷暖混光", en: "Neon", film: "霓虹恶魔", year: 2016, by: "Nicolas Winding Refn" },
  { id: "candle", name: "烛火局部光", en: "Candle", film: "巴里·林登", year: 1975, by: "Stanley Kubrick" },
  { id: "volumetric", name: "斜向体积光", en: "Volumetric", film: "乡愁", year: 1983, by: "Andrei Tarkovsky" },
  { id: "hard", name: "硬光", en: "Hard", film: "用心棒", year: 1961, by: "Akira Kurosawa" },
  { id: "soft", name: "柔光", en: "Soft", film: "处女之死", year: 1999, by: "Sofia Coppola" },
];

/** 竖屏 9:16，30fps，每束光 1.8 秒，片段间 0.5 秒交叉淡入 */
export const WIDTH = 1080;
export const HEIGHT = 1920;
export const FPS = 30;
export const CLIP_FRAMES = 54;
export const OVERLAP = 15;
export const DURATION = CLIPS.length * CLIP_FRAMES;
