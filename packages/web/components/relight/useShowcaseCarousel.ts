"use client";

/**
 * 灯箱中央的自动轮播状态，同时驱动四周的光片联动。
 *
 * 序列第 0 帧是用户给的那张原始均匀亮光底图（original.webp），
 * 第 1..N 帧是同一张脸被 17 束光重打的结果。时间往前走时，
 * 当前帧的光型 id 就是 LightFilmCard 的高亮目标，所以两边天然同步。
 *
 * 三个暂停源彼此独立：
 *  - playing=false：用户按了播放/暂停键（意图）
 *  - suspended：外部临时挂起（悬停光片、弹层打开）
 *  - prefers-reduced-motion：系统要求减少动效
 * seek() 只改帧不改变播放意图，供悬停联动用；step() 是用户手动切帧，会停播。
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { LIGHTING_PRESETS } from "@/lib/lighting";

export const ORIGINAL_FRAME = "original";
const HOLD_ORIGINAL_MS = 3600;
const HOLD_LIGHT_MS = 2600;

export function useShowcaseCarousel(allowedIds: string[], suspended = false) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);

  // 轮播序列 = 原图 + 当前筛选命中的光型（顺序固定按 LIGHTING_PRESETS）
  const sequence = useMemo(() => [ORIGINAL_FRAME, ...allowedIds], [allowedIds]);
  const count = sequence.length;
  const frameId = sequence[Math.min(index, count - 1)] ?? ORIGINAL_FRAME;
  const presetIndex = frameId === ORIGINAL_FRAME ? -1 : LIGHTING_PRESETS.findIndex((p) => p.id === frameId);
  const preset = presetIndex >= 0 ? LIGHTING_PRESETS[presetIndex] : null;

  // 筛选变化让序列变短时，把越界的 index 收回，避免停在空帧
  useEffect(() => {
    setIndex((i) => Math.min(i, Math.max(0, count - 1)));
  }, [count]);

  const reduced = useMemo(
    () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    []
  );
  const active = playing && !suspended && !reduced && count > 1;

  useEffect(() => {
    if (!active) return;
    const delay = frameId === ORIGINAL_FRAME ? HOLD_ORIGINAL_MS : HOLD_LIGHT_MS;
    const timer = window.setTimeout(() => setIndex((i) => (i + 1) % count), delay);
    return () => window.clearTimeout(timer);
  }, [active, count, frameId]);

  /** 悬停联动：跳到指定帧，但不改播放意图，离开后自动继续 */
  const seek = useCallback(
    (id: string) => {
      const i = sequence.indexOf(id);
      if (i >= 0) setIndex(i);
    },
    [sequence]
  );

  /** 用户手动切帧：停播，避免和用户抢控制权 */
  const step = useCallback(
    (dir: 1 | -1) => {
      setIndex((i) => ((i + dir) % count + count) % count);
      setPlaying(false);
    },
    [count]
  );

  /** 播放/暂停键：重按即恢复播放 */
  const toggle = useCallback(() => setPlaying((v) => !v), []);

  return { frameId, preset, presetIndex, playing, active, count, seek, step, toggle };
}

export type ShowcaseCarousel = ReturnType<typeof useShowcaseCarousel>;
