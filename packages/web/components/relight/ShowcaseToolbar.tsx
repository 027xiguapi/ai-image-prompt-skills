"use client";

/** 灯箱顶栏：品牌 / 搜索 / 计数 / 入口，以及分类 + 场景 + 类型 + 情绪四层筛选 */

import { ArrowRight, ChevronDown, Search, X } from "lucide-react";
import { LIGHTING_PRESETS } from "@/lib/lighting";
import { CATEGORY_TABS } from "./showcase-art";
import type { ShowcaseFilters } from "./useShowcaseFilters";

const SELECT_BASE =
  "h-9 cursor-pointer appearance-none rounded-full border bg-[#f7f7f6] py-0 pr-[26px] pl-3.5 text-[12.5px] text-[#6f6a63] transition-colors hover:border-[#dcd7cf] hover:text-[#1b1917]";

const ENTER_BASE =
  "inline-flex items-center gap-1.5 rounded-full border border-[#e6e2dc] bg-white px-3.5 py-[7px] text-[12.5px] whitespace-nowrap text-[#1b1917] no-underline transition-colors hover:border-[#1b1917] hover:bg-[#1b1917] hover:text-white";

export function ShowcaseToolbar({
  filters,
  workbench,
  onEnter,
}: {
  filters: ShowcaseFilters;
  workbench: boolean;
  onEnter: () => void;
}) {
  const {
    filter,
    setFilter,
    query,
    setQuery,
    scene,
    setScene,
    genre,
    setGenre,
    emotion,
    setEmotion,
    sceneOpts,
    genreOpts,
    emotionOpts,
    shown,
    hasFilter,
    resetFilters,
  } = filters;

  return (
    <>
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
    </>
  );
}
