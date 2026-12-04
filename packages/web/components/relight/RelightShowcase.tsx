"use client";

/**
 * 光影灯箱：把 17 种光型当成一组悬在白底上的光片，围住中间那张自动轮播的脸。
 * 白底不铺任何大面积底色，暗色只存在于卡片与中央舞台内部，所以整页仍是白的。
 *
 * 这个文件只做编排：筛选状态、舞台几何、轮播、卡片、主张区、底栏和放大弹层
 * 分别放在 useShowcaseFilters / useShowcaseStage / useShowcaseCarousel /
 * LightFilmCard / ShowcaseManifesto / ShowcaseFooter / LightDetailModal 里。
 */

import { useCallback, useMemo, useState } from "react";
import { LIGHTING_PRESETS, presetById } from "@/lib/lighting";
import { LightDetailModal } from "./LightDetailModal";
import { LightFilmCard } from "./LightFilmCard";
import { ShowcaseFooter } from "./ShowcaseFooter";
import { ShowcaseManifesto } from "./ShowcaseManifesto";
import { ShowcaseToolbar } from "./ShowcaseToolbar";
import { slotOf } from "./showcase-art";
import { useShowcaseCarousel } from "./useShowcaseCarousel";
import { useShowcaseFilters } from "./useShowcaseFilters";
import { useShowcaseStage } from "./useShowcaseStage";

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
  const [detailId, setDetailId] = useState<string | null>(null);
  const filters = useShowcaseFilters();
  const { stageRef, narrow } = useShowcaseStage();

  // 轮播只在筛选命中的光型之间跑；hover 光片或弹层打开时临时挂起自动播放
  const allowedIds = useMemo(
    () => LIGHTING_PRESETS.filter((p) => filters.matches.has(p.id)).map((p) => p.id),
    [filters.matches]
  );
  const [hover, setHover] = useState<string | null>(null);
  const suspended = Boolean(hover) || Boolean(detailId);
  const carousel = useShowcaseCarousel(allowedIds, suspended);

  const openDetail = useCallback((id: string) => setDetailId(id), []);
  const closeDetail = useCallback(() => setDetailId(null), []);

  const stepDetail = useCallback((dir: 1 | -1) => {
    setDetailId((id) => {
      if (!id) return id;
      const i = LIGHTING_PRESETS.findIndex((p) => p.id === id);
      if (i < 0) return id;
      return LIGHTING_PRESETS[(i + dir + LIGHTING_PRESETS.length) % LIGHTING_PRESETS.length].id;
    });
  }, []);

  // 悬停光片 → 中央轮播切到对应那束光；移开则回到自动播放
  const onHover = useCallback(
    (id: string | null) => {
      setHover(id);
      if (id) carousel.seek(id);
    },
    [carousel]
  );

  // CTA 跟随当前展示的光；原图帧没有对应光型时退回当前选中的
  const focus = carousel.preset ?? presetById(selectedId) ?? LIGHTING_PRESETS[0];

  const detailIndex = detailId ? LIGHTING_PRESETS.findIndex((p) => p.id === detailId) : -1;
  const detailPreset = detailIndex >= 0 ? LIGHTING_PRESETS[detailIndex] : null;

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

      <ShowcaseToolbar filters={filters} workbench={workbench} onEnter={onEnter} />

      <ShowcaseManifesto
        carousel={carousel}
        focus={focus}
        shown={filters.shown}
        workbench={workbench}
        onPick={onPick}
        onEnter={onEnter}
      />

      <div className="pointer-events-none absolute inset-0 z-[2] max-[1080px]:static max-[1080px]:flex max-[1080px]:snap-x max-[1080px]:snap-proximity max-[1080px]:items-center max-[1080px]:gap-3 max-[1080px]:overflow-x-auto max-[1080px]:px-4 max-[1080px]:py-[18px]">
        {LIGHTING_PRESETS.map((p, i) => (
          <LightFilmCard
            key={p.id}
            preset={p}
            index={i}
            slot={slotOf(p.id, i)}
            narrow={narrow}
            selected={p.id === selectedId}
            active={p.id === carousel.frameId}
            dim={!filters.matches.has(p.id)}
            onHover={onHover}
            onOpen={openDetail}
          />
        ))}
      </div>

      <ShowcaseFooter />

      {detailPreset && (
        <LightDetailModal
          preset={detailPreset}
          index={detailIndex}
          onClose={closeDetail}
          onStep={stepDetail}
        />
      )}
    </div>
  );
}
