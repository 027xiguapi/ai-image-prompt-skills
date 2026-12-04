"use client";

/**
 * 光影灯箱：把 17 种光型当成一组悬在白底上的光片，围住中间那句主张。
 * 交互：悬停预览光型说明，点击选中（下方工作台同步），按钮进入工作台。
 * 视觉：白底不铺任何大面积底色，暗色只存在于卡片内部，所以整页仍是白的。
 *
 * 样式全部走 Tailwind 工具类；只有"每张卡片自己的坐标 / 尺寸 / 倾角"这类
 * 数据驱动的几何值用 inline style，以及剧照加载前兜底的那层渐变。
 *
 * 卡片画面用的是真实电影剧照（scripts/build-relight-stills.mjs 从本地导演色卡
 * 素材里挑帧压缩而来），每束光对应一帧最能说明这种光的画面。
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, ChevronDown, Search, X } from "lucide-react";
import {
  EMOTION_OPTIONS,
  GENRE_OPTIONS,
  LIGHTING_PRESETS,
  SCENE_OPTIONS,
  optionsInUse,
  presetById,
  type LightingPreset,
} from "@/lib/lighting";
import { RELIGHT_STILLS, RELIGHT_STILL_CATEGORIES } from "@/lib/relight-stills";

type Slot = { x: number; y: number; w: number; ar: number; rot: number; d: number };

/** 手工排位：x/y 为卡片中心在舞台中的百分比，w 宽（px），ar 宽高比，rot 倾角，d 视差权重 */
const SLOTS: Record<string, Slot> = {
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

/**
 * 分类标签来自「这束光的剧照属于哪一类导演」—— 也就是素材目录的一级分类，
 * 只有真的有光型落进去的分类才出现（目前 9 类，动画奇幻那类没有对应的光型）。
 */
const CATEGORY_TABS: { id: string; label: string; title: string }[] = [
  { id: "all", label: "全部", title: `全部 ${LIGHTING_PRESETS.length} 束光` },
  ...RELIGHT_STILL_CATEGORIES.map((c) => ({
    id: c.id,
    label: c.short,
    title: `${c.title} · ${c.count} 束光`,
  })),
];

/** 颗粒：一段 140×140 的 feTurbulence，用 inline style 铺，省得在 class 里转义 */
const GRAIN =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3'/%3E%3C/filter%3E%3Crect width='140' height='140' filter='url(%23n)'/%3E%3C/svg%3E\")";

/** 冷暖 → 光色 */
function glowOf(p: LightingPreset): string {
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
 * 一张"光片"＝一束光落在暗场里。
 * 光来的方向由 light 坐标推出来（从光源指向画面中心），光质（软/硬/窄/散）由分组和强度决定，
 * 所以 17 张卡片彼此不同，而且差异是有依据的，不是随手渐变。
 */
function artStyle(p: LightingPreset): React.CSSProperties {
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
    `radial-gradient(${back ? "30% 36%" : "20% 18%"} at ${x}% ${y}%, rgba(${g},${core.toFixed(2)}) 0%, rgba(${g},${(core * 0.28).toFixed(2)}) 40%, rgba(${g},0) 72%)`,
  );

  // 2. 光束
  if (pool) {
    layers.push(
      `radial-gradient(54% 48% at ${x}% ${y}%, rgba(${g},${(peak * 0.92).toFixed(2)}) 0%, rgba(${g},${(peak * 0.3).toFixed(2)}) 36%, rgba(${g},0) 76%)`,
    );
  } else if (back) {
    layers.push(
      `linear-gradient(${travel}deg, rgba(${g},${peak.toFixed(2)}) 0%, rgba(${g},${(peak * 0.42).toFixed(2)}) 12%, rgba(${g},0) 46%)`,
    );
  } else {
    const w = hard ? 0.07 : soft ? 0.26 : 0.15;
    const a = 50 - w * 100;
    const b = 50 + w * 100;
    layers.push(
      `linear-gradient(${beamAngle}deg, rgba(${g},0) ${Math.max(0, a - w * 120).toFixed(0)}%, rgba(${g},${(peak * 0.22).toFixed(2)}) ${a.toFixed(0)}%, rgba(${g},${peak.toFixed(2)}) 50%, rgba(${g},${(peak * 0.22).toFixed(2)}) ${b.toFixed(0)}%, rgba(${g},0) ${Math.min(100, b + w * 120).toFixed(0)}%)`,
    );
  }

  // 3. 阴影边界：光走到哪里停下，这条边就是画面的"结构"
  if (!pool) {
    const edge = hard ? 62 : soft ? 84 : 72;
    const fade = hard ? 0.6 : soft ? 15 : 5;
    layers.push(
      `linear-gradient(${travel}deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0) ${(edge - fade).toFixed(1)}%, rgba(0,0,0,.5) ${(edge + fade).toFixed(1)}%, rgba(0,0,0,.5) 100%)`,
    );
  }

  // 4. 窗光再补两道平行的亮带，像光穿过窗棂
  if (p.id === "window") {
    layers.push(
      `repeating-linear-gradient(${beamAngle}deg, rgba(${g},0) 0%, rgba(${g},0) 22%, rgba(${g},${(0.1 + i * 0.1).toFixed(2)}) 27%, rgba(${g},0) 32%, rgba(${g},0) 56%)`,
    );
  }

  // 5. 环境溢出
  layers.push(
    `radial-gradient(118% 108% at ${x}% ${y}%, rgba(${g},${amb.toFixed(2)}) 0%, rgba(${g},0) 62%)`,
  );

  // 6. 地面压暗，留一点落地的体积
  layers.push("linear-gradient(to top, rgba(0,0,0,.58) 0%, rgba(0,0,0,0) 44%)");

  // 7. 低反差的片子整体抬高暗部，避免每张都一样黑
  if (i < 0.45) {
    layers.push(
      `radial-gradient(96% 92% at 50% 46%, rgba(${g},${((0.45 - i) * 0.5).toFixed(2)}) 0%, rgba(${g},0) 82%)`,
    );
  }

  // 8. 底色
  layers.push(`radial-gradient(105% 100% at 50% 42%, ${deepOf(p)} 0%, #070706 100%)`);

  return { backgroundImage: layers.join(", ") };
}

const SELECT_BASE =
  "h-9 cursor-pointer appearance-none rounded-full border bg-[#f7f7f6] py-0 pr-[26px] pl-3.5 text-[12.5px] text-[#6f6a63] transition-colors hover:border-[#dcd7cf] hover:text-[#1b1917]";

const ENTER_BASE =
  "inline-flex items-center gap-1.5 rounded-full border border-[#e6e2dc] bg-white px-3.5 py-[7px] text-[12.5px] whitespace-nowrap text-[#1b1917] no-underline transition-colors hover:border-[#1b1917] hover:bg-[#1b1917] hover:text-white";

export function RelightShowcase({
  selectedId,
  onPick,
  onEnter,
  workbench = true,
}: {
  selectedId: string;
  onPick: (id: string) => void;
  onEnter: () => void;
  /** 工作台收起时，右上角按钮改成"看导演色卡"，避免出现点了没反应的按钮 */
  workbench?: boolean;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [scene, setScene] = useState("");
  const [genre, setGenre] = useState("");
  const [emotion, setEmotion] = useState("");
  const stageRef = useRef<HTMLDivElement | null>(null);
  /* 窄屏（<=1080）不再散落，改成横向可滑的光片带。
     用 JS 判定而不是纯 CSS 变体，是因为卡片的 left/top/width/transform 都是内联几何值，
     内联样式优先级高于 max-[1080px]: 工具类，必须由 JS 直接给出窄屏版本。 */
  const [narrow, setNarrow] = useState(false);

  /* 光片尺寸跟着舞台宽度等比缩放：窄屏时才不会挤成一团 */
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const fit = (w: number) => {
      const k = Math.min(1, Math.max(0.64, w / 1560));
      el.style.setProperty("--k", k.toFixed(3));
    };
    fit(el.clientWidth);
    const ro = new ResizeObserver(([entry]) => fit(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* 窄屏判定直接问同一条媒体查询，保证和 max-[1080px]: 变体永远同步。
     不能用 window.innerWidth：它含滚动条宽度，会和媒体查询差十几 px，
     在那个夹缝里就会出现「CSS 已改成 static、JS 还按绝对定位」的错配。 */
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1080px)");
    const sync = () => setNarrow(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  /* 鼠标视差：整片卡片跟着指针轻微反向位移，做出"悬浮"的空间感 */
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let raf = 0;
    let tx = 0;
    let ty = 0;
    const paint = () => {
      raf = 0;
      el.style.setProperty("--px", `${tx.toFixed(2)}px`);
      el.style.setProperty("--py", `${ty.toFixed(2)}px`);
    };
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      tx = -((e.clientX - r.left) / r.width - 0.5) * 30;
      ty = -((e.clientY - r.top) / r.height - 0.5) * 22;
      if (!raf) raf = requestAnimationFrame(paint);
    };
    const onLeave = () => {
      tx = 0;
      ty = 0;
      if (!raf) raf = requestAnimationFrame(paint);
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    return () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  const q = query.trim().toLowerCase();
  const matches = useMemo(() => {
    const set = new Set<string>();
    for (const p of LIGHTING_PRESETS) {
      const okCategory = filter === "all" || RELIGHT_STILLS[p.id]?.categoryId === filter;
      const okScene = !scene || p.scenes.includes(scene);
      const okGenre = !genre || p.genres.includes(genre);
      const okEmotion = !emotion || p.emotions.includes(emotion);
      const s = RELIGHT_STILLS[p.id];
      // 搜索也覆盖导演 / 片名 / 分类，输「王家卫」「巴洛克」都能命中
      const hay = `${p.name}${p.en}${p.cue}${p.best}${p.scenes.join("")}${p.genres.join("")}${p.emotions.join("")}${
        s ? `${s.director}${s.directorEn}${s.film}${s.category}` : ""
      }`;
      const okText = !q || hay.toLowerCase().includes(q);
      if (okCategory && okScene && okGenre && okEmotion && okText) set.add(p.id);
    }
    return set;
  }, [filter, q, scene, genre, emotion]);

  const sceneOpts = useMemo(() => optionsInUse("scenes", SCENE_OPTIONS), []);
  const genreOpts = useMemo(() => optionsInUse("genres", GENRE_OPTIONS), []);
  const emotionOpts = useMemo(() => optionsInUse("emotions", EMOTION_OPTIONS), []);

  const hasFilter = Boolean(filter !== "all" || q || scene || genre || emotion);
  const resetFilters = () => {
    setFilter("all");
    setQuery("");
    setScene("");
    setGenre("");
    setEmotion("");
  };

  const focus = presetById(hover ?? selectedId) ?? LIGHTING_PRESETS[0];
  const focusStill = RELIGHT_STILLS[focus.id];
  const isHover = Boolean(hover);
  const shown = matches.size;

  return (
    <div
      ref={stageRef}
      className="relative isolate flex h-[clamp(620px,calc(100vh_-_56px),1000px)] w-full flex-col overflow-hidden border-b border-[#f0ece6] bg-white [--k:1] [--px:0px] [--py:0px] max-[1080px]:h-auto max-[1080px]:min-h-0"
    >
      {/* 中心一层几乎看不出的暖光，只为让纯白不显死板 */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-0 bg-[radial-gradient(46%_40%_at_50%_47%,rgba(255,214,176,0.1),transparent_72%)]"
      />

      <div className="relative z-[6] flex flex-wrap items-center gap-3 px-[30px] pt-4 max-[1080px]:px-4 max-[1080px]:pt-3.5">
        <div className="flex items-center gap-2.5">
          <span className="grid size-[34px] place-items-center rounded-[10px] bg-[#1b1917]">
            <i className="block size-[9px] rounded-full bg-[#ffcf8f] shadow-[0_0_0_4px_rgba(255,207,143,0.16),0_0_14px_4px_rgba(255,190,120,0.55)]" />
          </span>
          <span>
            <b className="block text-[13.5px] font-bold tracking-[.02em] text-[#1b1917]">光影灯箱</b>
            <small className="block font-mono text-[10.5px] tracking-[.06em] text-[#9aa0a8]">
              {LIGHTING_PRESETS.length} 束光 · 换光预览
            </small>
          </span>
        </div>

        <label className="flex h-9 max-w-[360px] min-w-[250px] flex-1 items-center gap-2 rounded-full border border-[#eceae6] bg-[#f7f7f6] px-3.5 max-[1080px]:order-9 max-[1080px]:max-w-none max-[1080px]:min-w-full">
          <Search size={14} className="flex-none text-[#a6a29b]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="试试：伦勃朗、窗光、王家卫、烛火…"
            aria-label="搜索光型"
            className="w-full border-0 bg-transparent p-0 text-[12.5px] text-ink outline-none placeholder:text-[#a8a49d]"
          />
        </label>

        <span className="flex-1" />

        <span className="font-mono text-[11px] text-[#a8a49d]">
          {shown} / {LIGHTING_PRESETS.length}
        </span>
        {workbench ? (
          <button className={ENTER_BASE} onClick={onEnter}>
            进入工作台 <ArrowRight size={14} />
          </button>
        ) : (
          <a className={ENTER_BASE} href="#director-wall">
            看导演色卡 <ArrowRight size={14} />
          </a>
        )}
      </div>

      <div className="relative z-[6] flex flex-wrap items-center gap-2 px-[30px] pt-2.5 max-[1080px]:px-4">
        <div className="flex flex-wrap gap-0.5 rounded-full bg-[#f7f7f6] p-[3px]" role="tablist" aria-label="按导演风格分类">
          {CATEGORY_TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={filter === t.id}
              title={t.title}
              className={`rounded-full border-0 px-3 py-[5px] text-[12.5px] whitespace-nowrap transition-colors ${
                filter === t.id
                  ? "bg-white text-[#1b1917] shadow-[0_1px_3px_rgba(28,25,22,.1)]"
                  : "bg-transparent text-[#7c776f] hover:text-[#1b1917]"
              }`}
              onClick={() => setFilter(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <label className="relative inline-flex items-center">
          <span className="sr-only">按场景筛选</span>
          <select
            value={scene}
            onChange={(e) => setScene(e.target.value)}
            className={`${SELECT_BASE} ${scene ? "border-[#1b1917] bg-white text-[#1b1917]" : "border-[#eceae6]"}`}
          >
            <option value="">场景</option>
            {sceneOpts.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <ChevronDown size={12} className="pointer-events-none absolute right-2.5 text-[#a6a29b]" />
        </label>

        <label className="relative inline-flex items-center">
          <span className="sr-only">按影片类型筛选</span>
          <select
            value={genre}
            onChange={(e) => setGenre(e.target.value)}
            className={`${SELECT_BASE} ${genre ? "border-[#1b1917] bg-white text-[#1b1917]" : "border-[#eceae6]"}`}
          >
            <option value="">影片类型</option>
            {genreOpts.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
          <ChevronDown size={12} className="pointer-events-none absolute right-2.5 text-[#a6a29b]" />
        </label>

        <label className="relative inline-flex items-center">
          <span className="sr-only">按情绪筛选</span>
          <select
            value={emotion}
            onChange={(e) => setEmotion(e.target.value)}
            className={`${SELECT_BASE} ${emotion ? "border-[#1b1917] bg-white text-[#1b1917]" : "border-[#eceae6]"}`}
          >
            <option value="">情绪 · {emotionOpts.length} 种</option>
            {emotionOpts.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <ChevronDown size={12} className="pointer-events-none absolute right-2.5 text-[#a6a29b]" />
        </label>

        {hasFilter && (
          <button
            className="grid size-9 place-items-center rounded-full border border-[#eceae6] bg-white p-0 text-[#8f8a82] transition-colors hover:border-[#1b1917] hover:bg-[#1b1917] hover:text-white"
            onClick={resetFilters}
            aria-label="清除全部筛选"
            title="清除全部筛选"
          >
            <X size={13} />
          </button>
        )}
      </div>

      <div className="pointer-events-none relative z-[5] flex flex-1 flex-col items-center justify-center px-5 pt-[34px] pb-[42px] text-center max-[1080px]:px-4 max-[1080px]:pt-[30px] max-[1080px]:pb-2">
        {/* 中央留一层白雾，让标题从暗卡片中间浮出来 */}
        <div
          aria-hidden
          className="pointer-events-none absolute -z-10 h-[380px] w-[min(700px,92%)] bg-[radial-gradient(closest-side,rgba(255,255,255,0.96)_28%,rgba(255,255,255,0.7)_58%,rgba(255,255,255,0)_100%)]"
        />

        <div className="mb-3.5 font-mono text-[10.5px] tracking-[0.42em] text-[#b3aea6]">
          MILK TEA · LIGHT STUDY
        </div>
        <h1 className="m-0 font-serif text-[clamp(40px,4.6vw,66px)] leading-[1.45] font-medium tracking-[0.1em] text-[#1b1917]">
          借一束
          <br />
          电影的光
        </h1>
        <div className="mt-6 flex items-center gap-3.5 text-[11.5px] leading-[1.9] tracking-[0.06em] text-[#8f8a82]">
          <span className="block h-px w-9 bg-[#e2ddd5]" />
          <span>{LIGHTING_PRESETS.length} 束光 · 只把光重新打一遍</span>
          <span className="block h-px w-9 bg-[#e2ddd5]" />
        </div>

        <div className="mt-6 flex min-h-[74px] flex-col items-center justify-start gap-1 px-4 transition-opacity duration-200 max-[1080px]:min-h-0">
          {shown === 0 ? (
            <>
              <b className="text-[13px] font-bold text-[#1b1917]">没有匹配的光型</b>
              <span className="max-w-[380px] text-[11.5px] leading-[1.7] text-[#8f8a82]">
                换一个场景、类型或情绪，或者点筛选栏右侧的 × 清空全部条件。
              </span>
            </>
          ) : (
            <>
              <b className={`text-[13px] font-bold ${isHover ? "text-accent" : "text-[#1b1917]"}`}>
                {focus.name}
                <em className="ml-2 font-mono text-[10px] font-normal tracking-[.1em] text-[#b3aea6] not-italic uppercase">
                  {focus.en}
                </em>
              </b>
              <span className="max-w-[380px] text-[11.5px] leading-[1.7] text-[#8f8a82]">{focus.cue}</span>
              {focusStill && (
                <span className="font-mono text-[10px] tracking-[.08em] text-[#b3aea6]">
                  {focusStill.director}
                  {focusStill.film ? `《${focusStill.film}》` : ""}
                </span>
              )}
            </>
          )}
        </div>

        <button
          className="pointer-events-auto mt-1 inline-flex items-center gap-2 rounded-full border-0 bg-[#1b1917] px-[22px] py-[11px] text-[12.5px] text-white shadow-[0_8px_22px_rgba(27,25,23,0.18)] transition-all hover:bg-black hover:text-white hover:shadow-[0_12px_28px_rgba(27,25,23,0.26)] disabled:cursor-not-allowed disabled:opacity-40"
          disabled={shown === 0}
          onClick={() => {
            if (shown === 0) return;
            onPick(focus.id);
            if (workbench) onEnter();
          }}
        >
          {shown === 0
            ? "先换个筛选条件"
            : workbench
              ? `用「${focus.name}」开始换光`
              : `选中「${focus.name}」`}
          <ArrowRight size={15} />
        </button>
      </div>

      <div className="pointer-events-none absolute inset-0 z-[2] max-[1080px]:static max-[1080px]:flex max-[1080px]:snap-x max-[1080px]:snap-proximity max-[1080px]:items-center max-[1080px]:gap-3 max-[1080px]:overflow-x-auto max-[1080px]:px-4 max-[1080px]:py-[18px]">
        {LIGHTING_PRESETS.map((p, i) => {
          // 新增光型没排位时给个兜底位，免得整块塌掉
          const slot = SLOTS[p.id] ?? {
            x: 12 + ((i * 17) % 76),
            y: 24 + ((i * 13) % 56),
            w: 168,
            ar: 1.35,
            rot: ((i % 5) - 2) * 1.4,
            d: 1,
          };
          const on = p.id === selectedId;
          const dim = !matches.has(p.id);
          const still = RELIGHT_STILLS[p.id];
          return (
            <button
              key={p.id}
              type="button"
              className={`group absolute border-0 bg-transparent p-0 text-left transition-opacity duration-300 max-[1080px]:static max-[1080px]:flex-none max-[1080px]:snap-start ${
                dim ? "pointer-events-none opacity-[0.16] max-[1080px]:hidden" : "pointer-events-auto"
              }`}
              style={
                narrow
                  ? { width: 168 }
                  : {
                      left: `${slot.x}%`,
                      top: `${slot.y}%`,
                      width: `calc(${slot.w}px * var(--k))`,
                      transform: `translate(calc(-50% + var(--px) * ${slot.d}), calc(-50% + var(--py) * ${slot.d})) rotate(${slot.rot}deg)`,
                    }
              }
              onMouseEnter={() => setHover(p.id)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(p.id)}
              onBlur={() => setHover(null)}
              onClick={() => onPick(p.id)}
              aria-pressed={on}
              title={`${p.name} · ${p.cue}${still ? `｜${still.director}《${still.film}》` : ""}`}
            >
              <span
                className="block animate-drift motion-reduce:animate-none"
                style={{ animationDelay: `${(i % 7) * 0.9 + (i % 3) * 0.4}s` }}
              >
                <span
                  className={`relative block w-full rounded-[3px] bg-white p-[5px] transition-[transform,box-shadow] duration-[350ms] ease-[cubic-bezier(0.2,0.7,0.3,1)] group-hover:-translate-y-[9px] group-hover:scale-[1.035] group-hover:shadow-[0_26px_48px_rgba(28,25,22,0.2)] group-focus-visible:-translate-y-[9px] group-focus-visible:scale-[1.035] ${
                    on ? "ring-[1.5px] ring-[rgba(176,57,42,0.8)]" : ""
                  } ${dim ? "shadow-[0_6px_14px_rgba(28,25,22,0.05)]" : "shadow-[0_12px_28px_rgba(28,25,22,0.13),0_2px_6px_rgba(28,25,22,0.07)]"}`}
                  style={{ aspectRatio: slot.ar }}
                >
                  {/* 悬停时透出这束光自己的颜色，像灯箱被点亮 */}
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-0 rounded-[3px] opacity-0 transition-opacity duration-300 group-hover:opacity-100"
                    style={{ boxShadow: `0 0 34px -6px rgba(${glowOf(p)},0.55)` }}
                  />
                  <span
                    className="relative block size-full overflow-hidden rounded-[1px] bg-[#0d0f11] transition-[filter] duration-[350ms] group-hover:brightness-[1.12] group-hover:saturate-[1.06] after:absolute after:inset-0 after:shadow-[inset_0_0_30px_7px_rgba(0,0,0,0.42)] after:content-['']"
                    style={artStyle(p)}
                  >
                    {/* 剧照没加载出来时，下面这层渐变就是兜底画面 */}
                    {still && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={still.src}
                        alt={`${p.name} · ${still.director}《${still.film}》`}
                        className="absolute inset-0 size-full object-cover"
                        loading={i < 8 ? "eager" : "lazy"}
                        decoding="async"
                        draggable={false}
                      />
                    )}
                    {/* 底部压暗，保证片名在亮画面上也读得清 */}
                    <span className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/75 to-transparent" />
                    <i
                      className="pointer-events-none absolute inset-0 opacity-[0.16] mix-blend-overlay"
                      style={{ backgroundImage: GRAIN }}
                    />
                  </span>
                  <span className="absolute inset-x-2.5 bottom-2 flex flex-col gap-[1px] overflow-hidden [text-shadow:0_1px_6px_rgba(0,0,0,0.8)]">
                    {still && (
                      <span className="truncate font-mono text-[length:calc(8.5px*var(--k))] tracking-[.06em] whitespace-nowrap text-white/55">
                        {still.director}
                        {still.film ? `《${still.film}》` : ""}
                      </span>
                    )}
                    <span className="flex items-baseline gap-1.5 overflow-hidden">
                      <b className="flex-none text-[length:calc(11.5px*var(--k))] font-medium whitespace-nowrap text-white/95">
                        {p.name}
                      </b>
                      <small className="min-w-0 flex-1 truncate font-mono text-[length:calc(9px*var(--k))] tracking-[.1em] whitespace-nowrap text-white/50 uppercase">
                        {p.en}
                      </small>
                    </span>
                  </span>
                  <span className="absolute top-[7px] right-[9px] font-mono text-[9px] tracking-[.08em] text-white/45">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="relative z-[6] flex flex-wrap items-center gap-2.5 px-[30px] pb-4 font-mono text-[10.5px] tracking-[.06em] text-[#b3aea6] max-[1080px]:px-4">
        <span>光片取自真实电影截图</span>
        <span className="size-[3px] rounded-full bg-[#d8d3cb]" />
        <span>移动鼠标浏览 · 点击选中</span>
        <span className="size-[3px] rounded-full bg-[#d8d3cb]" />
        <span>场景 / 类型 / 情绪 可叠加筛选</span>
        <span className="size-[3px] rounded-full bg-[#d8d3cb]" />
        <a
          href="#lighting-skills"
          className="text-[#8f8a82] no-underline transition-colors hover:text-[#b0392a]"
        >
          看同一张脸的 17 种打光 ↓
        </a>
      </div>
    </div>
  );
}
