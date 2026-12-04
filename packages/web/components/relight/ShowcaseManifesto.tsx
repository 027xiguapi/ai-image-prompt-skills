"use client";

/**
 * 灯箱中央：一张自动轮播的脸。
 *
 * 第 0 帧是用户给的原始均匀亮光底图，之后 17 帧是同一张脸被重新打光的结果，
 * 全部挂进 DOM 用 opacity 交叉淡入 —— 切换没有白屏，也保证四周光片联动时
 * 中央图始终已经就位。悬停四周光片会把这里切到对应那束光。
 */

import { ArrowRight } from "lucide-react";
import { LIGHTING_PRESETS } from "@/lib/lighting";
import type { ShowcaseCarousel } from "./useShowcaseCarousel";
import { ORIGINAL_FRAME } from "./useShowcaseCarousel";

function srcOf(id: string) {
  return `/relight/skills/${id}.webp`;
}

export function ShowcaseManifesto({
  carousel,
  focus,
  shown,
  workbench,
  onPick,
  onEnter,
}: {
  carousel: ShowcaseCarousel;
  focus: (typeof LIGHTING_PRESETS)[number];
  shown: number;
  workbench: boolean;
  onPick: (id: string) => void;
  onEnter: () => void;
}) {
  const { frameId, preset, presetIndex, count } = carousel;
  const isOriginal = frameId === ORIGINAL_FRAME;

  return (
    <div className="pointer-events-none relative z-[5] flex flex-1 flex-col items-center justify-center px-5 pt-[26px] pb-[34px] text-center max-[1080px]:px-4 max-[1080px]:pt-[24px] max-[1080px]:pb-2">
      {/* 中央留一层白雾，让标题和舞台从暗卡片中间浮出来 */}
      <div
        aria-hidden
        className="pointer-events-none absolute -z-10 h-[430px] w-[min(660px,94%)] bg-[radial-gradient(closest-side,rgba(255,255,255,0.97)_30%,rgba(255,255,255,0.72)_60%,rgba(255,255,255,0)_100%)]"
      />

      <div className="mb-2 font-mono text-[10px] tracking-[0.42em] text-[#b3aea6]">MILK TEA · LIGHT STUDY</div>
      <h1 className="m-0 font-serif text-[clamp(30px,3.2vw,46px)] leading-[1.35] font-medium tracking-[0.09em] text-[#1b1917]">
        借一束电影的光
      </h1>
      <div className="mt-2 flex items-center gap-2.5 text-[10.5px] tracking-[0.05em] text-[#9c968d]">
        <span className="block h-px w-6 bg-[#e2ddd5]" />
        <span>先看原片，再看光怎么把它重打一遍</span>
        <span className="block h-px w-6 bg-[#e2ddd5]" />
      </div>

      {/* 轮播舞台：4:3，宽约 300px，正好落在四周光片围出的空隙里 */}
      <div className="pointer-events-auto relative mt-4 w-[min(300px,74vw)] overflow-hidden rounded-[9px] bg-[#0e1012] shadow-[0_20px_46px_rgba(28,25,22,0.2),0_2px_8px_rgba(28,25,22,0.08)] ring-1 ring-black/10 max-[1080px]:mt-3 max-[1080px]:w-[min(300px,76vw)]">
        <div className="relative aspect-[4/3] w-full">
          {LIGHTING_PRESETS.map((p) => (
            <img
              key={p.id}
              src={srcOf(p.id)}
              alt={`${p.name}：${p.cue}`}
              width={1024}
              height={768}
              draggable={false}
              loading="eager"
              decoding="async"
              className={`absolute inset-0 size-full object-cover transition-opacity duration-[620ms] ease-out ${
                frameId === p.id ? "opacity-100" : "opacity-0"
              }`}
            />
          ))}
          {/* 原始底图放在最上层，只有第 0 帧透出 */}
          <img
            src={srcOf(ORIGINAL_FRAME)}
            alt="原始底图：沙发上使用笔记本的人，均匀亮光"
            width={495}
            height={398}
            draggable={false}
            loading="eager"
            decoding="async"
            className={`absolute inset-0 size-full object-cover transition-opacity duration-[620ms] ease-out ${
              isOriginal ? "opacity-100" : "opacity-0"
            }`}
          />

          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[52%] bg-[linear-gradient(to_top,rgba(0,0,0,0.82),rgba(0,0,0,0.3)_48%,transparent)]" />

          {/* 帧信息 */}
          <div className="pointer-events-none absolute inset-x-3 bottom-2.5 flex items-end justify-between gap-3 text-left">
            <div className="min-w-0">
              <div className="truncate font-mono text-[9px] tracking-[.2em] text-white/55 uppercase">
                {isOriginal ? "ORIGINAL · 原始底图" : `${preset?.en}`}
              </div>
              <div className="mt-0.5 truncate font-serif text-[15px] tracking-[.05em] text-white">
                {isOriginal ? "均匀亮光" : preset?.name}
              </div>
            </div>
            <div className="flex-none font-mono text-[10px] tracking-[.1em] text-white/50">
              {isOriginal ? "00" : String(presetIndex + 1).padStart(2, "0")} / {LIGHTING_PRESETS.length}
            </div>
          </div>

          {/* 悬停说明：当前光型一句话 */}
          <div className="pointer-events-none absolute inset-x-3 top-2.5 text-left">
            <div className="line-clamp-2 text-[10.5px] leading-[1.6] text-white/75">
              {isOriginal ? "同一张脸、同一姿势、同一构图 —— 只有光在变" : preset?.cue}
            </div>
          </div>
        </div>
      </div>

      {/* 帧进度点：原图帧全部熄灭，之后当前光束对应的点亮成暖色 */}
      <div className="mt-2.5 flex max-w-[320px] flex-wrap items-center justify-center gap-[3px]">
        <span
          className={`block h-[3px] w-4 rounded-full transition-all duration-300 ${
            isOriginal ? "bg-accent" : "bg-[#ddd8d0]"
          }`}
        />
        {LIGHTING_PRESETS.map((p, i) => (
          <span
            key={p.id}
            className={`block h-[3px] w-2.5 rounded-full transition-all duration-300 ${
              frameId === p.id ? "bg-accent" : "bg-[#ddd8d0]"
            }`}
            title={p.name}
          />
        ))}
      </div>

      {/* 空筛选状态 */}
      {shown === 0 && (
        <div className="mt-3 flex flex-col items-center gap-1">
          <b className="text-[12.5px] font-bold text-[#1b1917]">没有匹配的光型</b>
          <span className="max-w-[360px] text-[11px] leading-[1.7] text-[#8f8a82]">
            换一个场景、类型或情绪，或点筛选栏右侧的 × 清空全部条件。
          </span>
        </div>
      )}

      <button
        className="pointer-events-auto mt-2.5 inline-flex items-center gap-2 rounded-full border-0 bg-[#1b1917] px-[20px] py-[9px] text-[12px] text-white shadow-[0_8px_22px_rgba(27,25,23,0.18)] transition-all hover:bg-black hover:text-white hover:shadow-[0_12px_28px_rgba(27,25,23,0.26)] disabled:cursor-not-allowed disabled:opacity-40"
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
        <ArrowRight size={14} />
      </button>
    </div>
  );
}
