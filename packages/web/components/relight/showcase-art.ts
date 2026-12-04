/**
 * 灯箱的纯数据与视觉计算：卡片排位、分类标签、加载兜底渐变。
 * 没有 React 状态，也没有 DOM 副作用，卡片和放大弹层共用同一份。
 */

import type { CSSProperties } from "react";
import { LIGHTING_PRESETS, type LightingPreset } from "@/lib/lighting";
import { RELIGHT_STILL_CATEGORIES } from "@/lib/relight-stills";

export type Slot = { x: number; y: number; w: number; ar: number; rot: number; d: number };

/** 手工排位：x/y 为卡片中心在舞台中的百分比，w 宽（px），ar 宽高比，rot 倾角，d 视差权重 */
export const SLOTS: Record<string, Slot> = {
  clamshell: { x: 26, y: 23, w: 158, ar: 0.92, rot: 3.2, d: 1.25 },
  loop: { x: 42, y: 19, w: 178, ar: 1.42, rot: -1.8, d: 1.4 },
  butterfly: { x: 58, y: 20, w: 148, ar: 0.9, rot: 2.4, d: 1.3 },
  top: { x: 73, y: 24, w: 188, ar: 1.45, rot: -2.2, d: 1.1 },
  rembrandt: { x: 10, y: 40, w: 206, ar: 1.45, rot: -3, d: 1.0 },
  split: { x: 25, y: 48, w: 162, ar: 0.9, rot: 2.6, d: 0.8 },
  short: { x: 76, y: 45, w: 168, ar: 1.3, rot: -2, d: 0.85 },
  rim: { x: 91, y: 38, w: 176, ar: 1.5, rot: 2.2, d: 1.15 },
  window: { x: 8, y: 64, w: 188, ar: 1.3, rot: 1.6, d: 1.05 },
  broad: { x: 23, y: 70, w: 146, ar: 0.88, rot: -2.8, d: 0.75 },
  sunset: { x: 78, y: 63, w: 198, ar: 1.4, rot: 1.4, d: 0.95 },
  lowkey: { x: 90, y: 71, w: 166, ar: 1.42, rot: -1.6, d: 1.2 },
  hard: { x: 14, y: 85, w: 158, ar: 1.4, rot: -2.4, d: 1.1 },
  volumetric: { x: 35, y: 81, w: 182, ar: 1.5, rot: 1.8, d: 0.9 },
  candle: { x: 52, y: 86, w: 148, ar: 1, rot: -1.4, d: 1.25 },
  neon: { x: 68, y: 82, w: 176, ar: 1.36, rot: 2.2, d: 1.0 },
  soft: { x: 85, y: 83, w: 152, ar: 1.34, rot: -2.6, d: 0.85 },
};

/** 新增光型还没排位时给个兜底位，免得整块塌掉 */
export function slotOf(id: string, index: number): Slot {
  return (
    SLOTS[id] ?? {
      x: 12 + ((index * 17) % 76),
      y: 24 + ((index * 13) % 56),
      w: 168,
      ar: 1.35,
      rot: ((index % 5) - 2) * 1.4,
      d: 1,
    }
  );
}

/**
 * 分类标签来自「这束光的剧照属于哪一类导演」，也就是素材目录的一级分类。
 * 只有真的有光型落进去的分类才出现（目前 9 类，动画奇幻那类没有对应的光型）。
 */
export const CATEGORY_TABS: { id: string; label: string; title: string }[] = [
  { id: "all", label: "全部", title: `全部 ${LIGHTING_PRESETS.length} 束光` },
  ...RELIGHT_STILL_CATEGORIES.map((c) => ({
    id: c.id,
    label: c.short,
    title: `${c.title} · ${c.count} 束光`,
  })),
];

/** 颗粒：一段 140×140 的 feTurbulence，用 inline style 铺，省得在 class 里转义 */
export const GRAIN =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3'/%3E%3C/filter%3E%3Crect width='140' height='140' filter='url(%23n)'/%3E%3C/svg%3E\")";

/** 冷暖 → 光色 */
export function glowOf(p: LightingPreset): string {
  const w = p.defaultWarmth;
  if (w >= 30) return "255,166,88";
  if (w >= 10) return "255,205,150";
  if (w > 0) return "250,226,190";
  if (w === 0) return "226,234,246";
  if (w > -10) return "200,218,244";
  return "152,188,246";
}

function deepOf(p: LightingPreset): string {
  const w = p.defaultWarmth;
  if (w >= 30) return "#1d130e";
  if (w >= 10) return "#1a1410";
  if (w <= -8) return "#0e131b";
  return "#16130f";
}

/**
 * 一张"光片"＝一束光落在暗场里，是剧照加载前的兜底画面。
 * 光来的方向由 light 坐标推出来（从光源指向画面中心），光质（软/硬/窄/散）由分组和强度决定，
 * 所以 17 张卡片彼此不同，而且差异是有依据的，不是随手渐变。
 */
export function artStyle(p: LightingPreset): CSSProperties {
  const g = glowOf(p);
  const x = Math.round(p.light.x * 100);
  const y = Math.round(p.light.y * 100);
  const i = Math.max(0.15, p.defaultIntensity / 100);

  // 光从光源位置射向画面中心：travel 是光行进方向的 CSS 角度
  const travel = (((Math.atan2(50 - x, -(50 - y)) * 180) / Math.PI + 360) % 360).toFixed(1);
  // 光束是一条沿行进方向的亮带，渐变轴要垂直于它；阴影边界则垂直于行进方向
  const beamAngle = ((Number(travel) + 90) % 360).toFixed(1);

  const hard = p.id === "hard";
  const soft = p.id === "soft" || p.id === "clamshell";
  const back = p.light.shape === "backlight";
  const pool = p.light.shape === "center";

  const core = 0.34 + i * 0.52;
  const amb = 0.04 + i * 0.09;
  const peak = (hard ? 0.46 : 0.28) + i * 0.26;

  const layers: string[] = [];

  // 1. 光源本体：小而亮的热点，让"光从哪来"一眼可见
  layers.push(
    `radial-gradient(${back ? "30% 36%" : "20% 18%"} at ${x}% ${y}%, rgba(${g},${core.toFixed(2)}) 0%, rgba(${g},${(core * 0.28).toFixed(2)}) 40%, rgba(${g},0) 72%)`
  );

  // 2. 光束
  if (pool) {
    layers.push(
      `radial-gradient(54% 48% at ${x}% ${y}%, rgba(${g},${(peak * 0.92).toFixed(2)}) 0%, rgba(${g},${(peak * 0.3).toFixed(2)}) 36%, rgba(${g},0) 76%)`
    );
  } else if (back) {
    layers.push(
      `linear-gradient(${travel}deg, rgba(${g},${peak.toFixed(2)}) 0%, rgba(${g},${(peak * 0.42).toFixed(2)}) 12%, rgba(${g},0) 46%)`
    );
  } else {
    const w = hard ? 0.07 : soft ? 0.26 : 0.15;
    const a = 50 - w * 100;
    const b = 50 + w * 100;
    layers.push(
      `linear-gradient(${beamAngle}deg, rgba(${g},0) ${Math.max(0, a - w * 120).toFixed(0)}%, rgba(${g},${(peak * 0.22).toFixed(2)}) ${a.toFixed(0)}%, rgba(${g},${peak.toFixed(2)}) 50%, rgba(${g},${(peak * 0.22).toFixed(2)}) ${b.toFixed(0)}%, rgba(${g},0) ${Math.min(100, b + w * 120).toFixed(0)}%)`
    );
  }

  // 3. 阴影边界：光走到哪里停下，这条边就是画面的"结构"
  if (!pool) {
    const edge = hard ? 62 : soft ? 84 : 72;
    const fade = hard ? 0.6 : soft ? 15 : 5;
    layers.push(
      `linear-gradient(${travel}deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0) ${(edge - fade).toFixed(1)}%, rgba(0,0,0,.5) ${(edge + fade).toFixed(1)}%, rgba(0,0,0,.5) 100%)`
    );
  }

  // 4. 窗光再补两道平行的亮带，像光穿过窗棂
  if (p.id === "window") {
    layers.push(
      `repeating-linear-gradient(${beamAngle}deg, rgba(${g},0) 0%, rgba(${g},0) 22%, rgba(${g},${(0.1 + i * 0.1).toFixed(2)}) 27%, rgba(${g},0) 32%, rgba(${g},0) 56%)`
    );
  }

  // 5. 环境溢出
  layers.push(
    `radial-gradient(118% 108% at ${x}% ${y}%, rgba(${g},${amb.toFixed(2)}) 0%, rgba(${g},0) 62%)`
  );

  // 6. 地面压暗，留一点落地的体积
  layers.push("linear-gradient(to top, rgba(0,0,0,.58) 0%, rgba(0,0,0,0) 44%)");

  // 7. 低反差的片子整体抬高暗部，避免每张都一样黑
  if (i < 0.45) {
    layers.push(
      `radial-gradient(96% 92% at 50% 46%, rgba(${g},${((0.45 - i) * 0.5).toFixed(2)}) 0%, rgba(${g},0) 82%)`
    );
  }

  // 8. 底色
  layers.push(`radial-gradient(105% 100% at 50% 42%, ${deepOf(p)} 0%, #070706 100%)`);

  return { backgroundImage: layers.join(", ") };
}
