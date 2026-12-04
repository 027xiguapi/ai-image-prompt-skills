"use client";

/**
 * 点光片后的放大弹层：左边这张光的真实电影剧照，右边对应的光线提示词。
 * 用 portal 挂到 body，避免被灯箱的 overflow-hidden 与层叠上下文裁到。
 * ESC 关闭、← → 在 17 束光之间切换、打开时锁住页面滚动。
 */

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { LIGHTING_PRESETS, buildRelightPrompt, type LightingPreset } from "@/lib/lighting";
import { RELIGHT_STILLS } from "@/lib/relight-stills";
import { artStyle } from "./showcase-art";

export function LightDetailModal({
  preset,
  index,
  onClose,
  onStep,
}: {
  preset: LightingPreset;
  index: number;
  onClose: () => void;
  onStep: (dir: 1 | -1) => void;
}) {
  const [tab, setTab] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setTab(0);
    setCopied(false);
  }, [preset.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      onStep(e.key === "ArrowRight" ? 1 : -1);
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose, onStep]);

  const still = RELIGHT_STILLS[preset.id];
  const prompt =
    tab === 0
      ? preset.prompt
      : buildRelightPrompt(preset, {
          intensity: preset.defaultIntensity,
          warmth: preset.defaultWarmth,
        });

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-[rgba(14,13,12,0.74)] p-4 backdrop-blur-[6px] max-[720px]:p-2"
      role="dialog"
      aria-modal="true"
      aria-label={`${preset.name} 光片与提示词`}
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[92vh] w-full max-w-[min(1120px,96vw)] flex-col overflow-hidden rounded-[12px] bg-white shadow-[0_30px_80px_rgba(0,0,0,0.4)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex-none border-b border-[#f0ece6] px-5 py-4 pr-[132px] max-[720px]:pr-[112px]">
          <div className="font-mono text-[10px] tracking-[.28em] text-[#b3aea6]">
            LIGHT STUDY · 光片 {String(index + 1).padStart(2, "0")} / {LIGHTING_PRESETS.length}
          </div>
          <h3 className="mt-1.5 mb-0 flex flex-wrap items-baseline gap-2 font-serif text-[20px] tracking-[.05em] text-[#1b1917]">
            {preset.name}
            <em className="font-mono text-[11px] tracking-[.08em] text-[#9c968d] not-italic uppercase">
              {preset.en}
            </em>
          </h3>
          <div className="mt-1 text-[11px] text-[#b3aea6]">
            {still
              ? `${still.director}《${still.film}》 · ${still.categoryShort}`
              : "电影剧照"}
          </div>
        </div>

        <div className="absolute top-4 right-4 z-10 flex items-center gap-1.5">
          <button
            type="button"
            className="grid size-8 cursor-pointer place-items-center rounded-full border-0 bg-[#f7f7f6] p-0 text-[#1b1917] transition-colors hover:bg-[#1b1917] hover:text-white"
            onClick={() => onStep(-1)}
            aria-label="上一束光"
          >
            <ArrowLeft size={15} />
          </button>
          <button
            type="button"
            className="grid size-8 cursor-pointer place-items-center rounded-full border-0 bg-[#f7f7f6] p-0 text-[#1b1917] transition-colors hover:bg-[#1b1917] hover:text-white"
            onClick={() => onStep(1)}
            aria-label="下一束光"
          >
            <ArrowRight size={15} />
          </button>
          <button
            type="button"
            className="grid size-8 cursor-pointer place-items-center rounded-full border-0 bg-[#f7f7f6] p-0 text-[#1b1917] transition-colors hover:bg-[#1b1917] hover:text-white"
            onClick={onClose}
            aria-label="关闭"
          >
            <X size={16} />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 gap-5 overflow-auto p-5 min-[900px]:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
          <div className="min-w-0">
            <div className="overflow-hidden rounded-[7px] bg-[#0d0f11]">
              {still ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  className="block w-full"
                  src={still.src}
                  alt={`${preset.name} · ${still.director}《${still.film}》`}
                />
              ) : (
                <div className="aspect-video w-full" style={artStyle(preset)} />
              )}
            </div>
            <div className="mt-2.5 flex flex-col gap-1 text-[11.5px] leading-[1.7] text-[#8f8a82]">
              <span>
                <b className="font-medium text-[#1b1917]">识别特征：</b>
                {preset.cue}
              </span>
              <span>
                <b className="font-medium text-[#1b1917]">适合：</b>
                {preset.best}
              </span>
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex gap-0.5 rounded-full bg-[#f7f7f6] p-[3px]" role="tablist" aria-label="提示词类型">
                {["光线片段", "完整提示词"].map((label, i) => (
                  <button
                    key={label}
                    type="button"
                    role="tab"
                    aria-selected={i === tab}
                    className={`cursor-pointer rounded-full border-0 px-3 py-[5px] text-[12px] transition-colors ${
                      i === tab
                        ? "bg-white text-[#1b1917] shadow-[0_1px_3px_rgba(28,25,22,.1)]"
                        : "bg-transparent text-[#7c776f] hover:text-[#1b1917]"
                    }`}
                    onClick={() => {
                      setTab(i);
                      setCopied(false);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span className="flex-1" />
              <button
                type="button"
                className="cursor-pointer rounded-full border border-[#e6e2dc] px-3 py-[5px] text-[11.5px] text-[#6f6a63] transition-colors hover:border-[#1b1917] hover:text-[#1b1917]"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(prompt);
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1600);
                  } catch {
                    setCopied(false);
                  }
                }}
              >
                {copied ? "已复制" : "复制提示词"}
              </button>
            </div>
            <div className="font-mono text-[10px] text-[#b3aea6]">
              {tab === 0 ? "可直接叠加到生图提示词的光线片段" : "含强度 / 冷暖 / 保留人物条件，可直接复制使用"}
            </div>
            <pre className="m-0 rounded-[8px] border border-[#eeeae3] bg-[#faf9f7] p-3.5 whitespace-pre-wrap break-words font-mono text-[11.5px] leading-[1.9] text-[#4a4540]">
              {prompt}
            </pre>
            <div className="font-mono text-[10px] tracking-[.06em] text-[#b3aea6]">
              ← → 切换光片 · ESC 关闭 · 点击遮罩关闭
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
