"use client";

import { useEffect, useState } from "react";
import type { LightboxItem } from "@/lib/types";

interface Props {
  items: LightboxItem[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
}

/** 全屏灯箱：左右方向键 / 按钮翻页，Esc 或点空白关闭，点图切换原尺寸 */
export function Lightbox({ items, index, onIndex, onClose }: Props) {
  const [natural, setNatural] = useState(false);
  const item = items[index];
  const multi = items.length > 1;

  useEffect(() => setNatural(false), [index]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" && index > 0) {
        e.preventDefault();
        onIndex(index - 1);
      } else if (e.key === "ArrowRight" && index < items.length - 1) {
        e.preventDefault();
        onIndex(index + 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, items.length, onClose, onIndex]);

  if (!item) return null;

  return (
    <div className="lightbox">
      <div className="lb-bar">
        <span className="grow">{item.caption}</span>
        {multi && (
          <span className="lb-count">
            {index + 1} / {items.length}
          </span>
        )}
        {multi && (
          <>
            <button onClick={() => onIndex(index - 1)} disabled={index <= 0}>
              ‹ 上一张
            </button>
            <button onClick={() => onIndex(index + 1)} disabled={index >= items.length - 1}>
              下一张 ›
            </button>
          </>
        )}
        <button onClick={() => window.open(item.src, "_blank", "noopener")}>新窗口打开</button>
        <button onClick={onClose}>关闭</button>
      </div>
      <div
        className="lb-stage"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        {/* 图片走代理，Next/Image 需要额外域名配置，这里用原生 img */}
        <img
          src={item.src}
          alt=""
          className={natural ? "natural" : ""}
          onClick={() => setNatural((v) => !v)}
        />
      </div>
    </div>
  );
}
