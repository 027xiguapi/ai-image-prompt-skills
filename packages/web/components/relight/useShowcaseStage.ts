"use client";

/**
 * 灯箱舞台的几何与视差：
 *  - --k 让卡片宽度随舞台等比缩放（ResizeObserver，取代三档媒体查询）
 *  - narrow 判定用同一条媒体查询，和卡片上的 max-[1080px]: 变体保持同步
 *  - 指针视差写进 --px/--py，卡片自己的 d 权重决定位移幅度
 *
 * 这两件事必须留在这里而不是 CSS：卡片的 left/top/width/transform 是内联值，
 * 内联样式优先级高于 max-[1080px]: 工具类，窄屏版本只能由 JS 直接给出。
 */

import { useEffect, useRef, useState } from "react";

export function useShowcaseStage() {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [narrow, setNarrow] = useState(false);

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

  useEffect(() => {
    // 不能用 window.innerWidth：它含滚动条宽度，会和媒体查询差十几 px，
    // 在那个夹缝里会出现「CSS 已改成 static、JS 还按绝对定位」的错配。
    const mq = window.matchMedia("(max-width: 1080px)");
    const sync = () => setNarrow(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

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

  return { stageRef, narrow };
}
