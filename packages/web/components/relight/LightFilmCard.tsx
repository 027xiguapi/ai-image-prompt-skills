"use client";

/** 一张悬在白底上的光片：上面是真实电影剧照，下面盖着光型名与片名 */

import type { LightingPreset } from "@/lib/lighting";
import { RELIGHT_STILLS } from "@/lib/relight-stills";
import { GRAIN, artStyle, glowOf, type Slot } from "./showcase-art";

export function LightFilmCard({
  preset,
  index,
  slot,
  narrow,
  selected,
  active,
  dim,
  onHover,
  onOpen,
}: {
  preset: LightingPreset;
  index: number;
  slot: Slot;
  narrow: boolean;
  selected: boolean;
  /** 中央轮播正停在这束光上：光片放大、点亮、描红边 */
  active: boolean;
  dim: boolean;
  onHover: (id: string | null) => void;
  onOpen: (id: string) => void;
}) {
  const p = preset;
  const still = RELIGHT_STILLS[p.id];
  const on = selected;

  return (
    <button
      type="button"
      className={`group absolute border-0 bg-transparent p-0 text-left transition-opacity duration-300 max-[1080px]:static max-[1080px]:flex-none max-[1080px]:snap-start ${
        dim ? "pointer-events-none opacity-[0.16] max-[1080px]:hidden" : "pointer-events-auto"
      } ${active ? "z-[3]" : "z-[1]"}`}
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
      onMouseEnter={() => onHover(p.id)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(p.id)}
      onBlur={() => onHover(null)}
      onClick={() => onOpen(p.id)}
      aria-pressed={on}
      title={`${p.name} · 点击放大看提示词${still ? `｜${still.director}《${still.film}》` : ""}`}
    >
      <span
        className="block animate-drift motion-reduce:animate-none"
        style={{ animationDelay: `${(index % 7) * 0.9 + (index % 3) * 0.4}s` }}
      >
        <span
          className={`relative block w-full rounded-[3px] bg-white p-[5px] transition-[transform,box-shadow] duration-[350ms] ease-[cubic-bezier(0.2,0.7,0.3,1)] group-hover:-translate-y-[9px] group-hover:scale-[1.035] group-hover:shadow-[0_26px_48px_rgba(28,25,22,0.2)] group-focus-visible:-translate-y-[9px] group-focus-visible:scale-[1.035] ${
            active ? "-translate-y-[7px] scale-[1.06] shadow-[0_24px_50px_rgba(28,25,22,0.28)]" : ""
          } ${on ? "ring-[1.5px] ring-[rgba(176,57,42,0.8)]" : ""} ${
            active && !on ? "ring-[1.5px] ring-[rgba(255,255,255,0.9)]" : ""
          } ${dim ? "shadow-[0_6px_14px_rgba(28,25,22,0.05)]" : "shadow-[0_12px_28px_rgba(28,25,22,0.13),0_2px_6px_rgba(28,25,22,0.07)]"}`}
          style={{ aspectRatio: slot.ar }}
        >
          {/* 轮播停在这束光上时，或悬停时，透出这束光自己的颜色 */}
          <span
            aria-hidden
            className={`pointer-events-none absolute inset-0 rounded-[3px] transition-opacity duration-300 ${
              active ? "opacity-100" : "opacity-0 group-hover:opacity-100"
            }`}
            style={{ boxShadow: `0 0 34px -6px rgba(${glowOf(p)},${active ? "0.8" : "0.55"})` }}
          />
          <span
            className={`relative block size-full overflow-hidden rounded-[1px] bg-[#0d0f11] transition-[filter] duration-[350ms] group-hover:brightness-[1.12] group-hover:saturate-[1.06] after:absolute after:inset-0 after:shadow-[inset_0_0_30px_7px_rgba(0,0,0,0.42)] after:content-[''] ${
              active ? "brightness-[1.14] saturate-[1.08]" : ""
            }`}
            style={artStyle(p)}
          >
            {/* 剧照没加载出来时，上面那层渐变就是兜底画面 */}
            {still && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={still.src}
                alt={`${p.name} · ${still.director}《${still.film}》`}
                className="absolute inset-0 size-full object-cover"
                loading={index < 8 ? "eager" : "lazy"}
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
            {String(index + 1).padStart(2, "0")}
          </span>
        </span>
      </span>
    </button>
  );
}
