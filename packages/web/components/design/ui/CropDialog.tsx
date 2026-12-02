"use client";

import { useEffect, useRef, useState } from "react";
import type { FabricImage } from "fabric";

type Mode = "move" | "nw" | "ne" | "sw" | "se";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function CropDialog({
  img,
  t,
  onClose,
  onApply,
}: {
  img: FabricImage;
  t: (key: string) => string;
  onClose: () => void;
  onApply: (dataUrl: string) => void;
}) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [rect, setRect] = useState<Rect>({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 });
  const drag = useRef<{ mode: Mode; startX: number; startY: number; rect: Rect } | null>(null);
  const src = (img as unknown as { getSrc(): string }).getSrc();
  const naturalW = img.width || 1;
  const naturalH = img.height || 1;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function start(mode: Mode, e: React.PointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    drag.current = { mode, startX: e.clientX, startY: e.clientY, rect };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  }

  function move(e: React.PointerEvent) {
    const d = drag.current;
    const box = boxRef.current;
    if (!d || !box) return;
    const bounds = box.getBoundingClientRect();
    const dx = (e.clientX - d.startX) / bounds.width;
    const dy = (e.clientY - d.startY) / bounds.height;
    const r = { ...d.rect };
    if (d.mode === "move") {
      r.x = clamp(d.rect.x + dx, 0, 1 - d.rect.w);
      r.y = clamp(d.rect.y + dy, 0, 1 - d.rect.h);
    } else {
      const right = d.rect.x + d.rect.w;
      const bottom = d.rect.y + d.rect.h;
      if (d.mode.includes("w")) {
        r.x = clamp(d.rect.x + dx, 0, right - 0.04);
        r.w = right - r.x;
      }
      if (d.mode.includes("e")) {
        r.w = clamp(d.rect.w + dx, 0.04, 1 - d.rect.x);
      }
      if (d.mode.includes("n")) {
        r.y = clamp(d.rect.y + dy, 0, bottom - 0.04);
        r.h = bottom - r.y;
      }
      if (d.mode.includes("s")) {
        r.h = clamp(d.rect.h + dy, 0.04, 1 - d.rect.y);
      }
    }
    setRect(r);
  }

  function end() {
    drag.current = null;
  }

  function apply() {
    const sx = Math.round(rect.x * naturalW);
    const sy = Math.round(rect.y * naturalH);
    const sw = Math.max(1, Math.round(rect.w * naturalW));
    const sh = Math.max(1, Math.round(rect.h * naturalH));
    const canvas = document.createElement("canvas");
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      ctx.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh);
      onApply(canvas.toDataURL("image/png"));
    };
    image.onerror = () => onClose();
    image.src = src;
  }

  return (
    <div className="dse-modalback" role="dialog" aria-modal="true" aria-label={t("裁剪")}>
      <div className="dse-modal crop">
        <header>
          <h2>{t("裁剪")}</h2>
          <button type="button" className="dse-modal-x" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </header>
        <div className="dse-crop-stage">
          <div
            className="dse-crop-box"
            ref={boxRef}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt="" draggable={false} />
            <div
              className="dse-crop-rect"
              style={{ left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.w * 100}%`, height: `${rect.h * 100}%` }}
              onPointerDown={(e) => start("move", e)}
            >
              {(["nw", "ne", "sw", "se"] as Mode[]).map((corner) => (
                <span
                  key={corner}
                  className={`dse-crop-handle ${corner}`}
                  onPointerDown={(e) => start(corner, e)}
                />
              ))}
            </div>
          </div>
        </div>
        <div className="dse-modal-acts">
          <button type="button" className="primary" onClick={apply}>
            {t("应用裁剪")}
          </button>
          <button type="button" onClick={() => setRect({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 })}>
            {t("重置")}
          </button>
          <button type="button" onClick={onClose}>
            {t("取消")}
          </button>
          <span className="dse-muted">
            {Math.round(rect.w * naturalW)} × {Math.round(rect.h * naturalH)} px
          </span>
        </div>
      </div>
    </div>
  );
}

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}
