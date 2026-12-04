"use client";

/**
 * 导演色卡墙：把本地整理好的「导演视觉风格色卡」显示在灯箱下面。
 * 图片由 scripts/build-director-cards.mjs 压缩进 public/directors/，
 * 这里只读 index.json，素材补齐后重跑脚本即可，无需改页面。
 * 样式全部走 Tailwind 原子类，不再依赖 globals.css 里的 .dwall/.dcard 等自定义类。
 */

import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";

type Swatch = { hex: string; name: string; ratio: number | null };

type DirectorItem = {
  no: string;
  nameZh: string;
  nameEn: string;
  categoryId: string;
  category: string;
  nationality: string;
  years: string;
  image: string;
  colors: Swatch[];
};

type Manifest = {
  total: number;
  skipped: number;
  categories: { id: string; title: string; count: number }[];
  items: DirectorItem[];
};

/* 分类胶囊：常态浅灰描边，选中反色 */
const CHIP_BASE =
  "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] transition-colors";
const CHIP_OFF =
  "border-[#eceae6] bg-[#f7f7f6] text-[#6f6a63] hover:border-[#dcd7cf] hover:text-[#1b1917]";
const CHIP_ON = "border-[#1b1917] bg-[#1b1917] text-white";

export function DirectorWall() {
  const [data, setData] = useState<Manifest | null>(null);
  const [cat, setCat] = useState("all");
  const [open, setOpen] = useState<DirectorItem | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/directors/index.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Manifest) => alive && setData(d))
      .catch(() => alive && setData(null));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  const items = useMemo(() => {
    if (!data) return [];
    return cat === "all" ? data.items : data.items.filter((i) => i.categoryId === cat);
  }, [data, cat]);

  if (!data || !data.total) return null;

  return (
    <section
      className="bg-white px-[30px] pt-[46px] pb-[76px] max-[720px]:px-4 max-[720px]:pt-8 max-[720px]:pb-14"
      id="director-wall"
    >
      <div className="mx-auto flex max-w-[1560px] flex-wrap items-end gap-4">
        <div>
          <div className="mb-2 font-mono text-[10px] tracking-[.34em] text-[#b3aea6]">
            DIRECTOR PALETTE · FILM COLOR
          </div>
          <h2 className="m-0 font-serif text-[30px] font-medium tracking-[.08em] text-[#1b1917]">
            导演色卡
          </h2>
          <p className="mt-1.5 mb-0 max-w-[520px] text-[12.5px] leading-[1.7] text-[#8f8a82]">
            每位导演的主色板都取自真实截图：先看他的色调，再决定这束光该偏暖还是偏冷。
          </p>
        </div>
        <span className="flex-1" />
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="导演色卡分类">
          <button
            role="tab"
            aria-selected={cat === "all"}
            className={`${CHIP_BASE} ${cat === "all" ? CHIP_ON : CHIP_OFF}`}
            onClick={() => setCat("all")}
          >
            全部
            <em
              className={`font-mono text-[10px] not-italic ${
                cat === "all" ? "text-white/[.62]" : "text-[#a8a49d]"
              }`}
            >
              {data.total}
            </em>
          </button>
          {data.categories.map((c) => {
            const on = cat === c.id;
            return (
              <button
                key={c.id}
                role="tab"
                aria-selected={on}
                className={`${CHIP_BASE} ${on ? CHIP_ON : CHIP_OFF}`}
                onClick={() => setCat(c.id)}
              >
                <span
                  className={`font-mono text-[10px] ${on ? "text-white/[.55]" : "text-[#b3aea6]"}`}
                >
                  {c.id}
                </span>
                {c.title}
                <em
                  className={`font-mono text-[10px] not-italic ${
                    on ? "text-white/[.62]" : "text-[#a8a49d]"
                  }`}
                >
                  {c.count}
                </em>
              </button>
            );
          })}
        </div>
      </div>

      <div className="mx-auto mt-6 grid max-w-[1560px] grid-cols-[repeat(auto-fill,minmax(268px,1fr))] gap-4">
        {items.map((it) => (
          <button
            key={it.no}
            className="group flex flex-col overflow-hidden rounded-[7px] border border-[#ececec] bg-white p-0 text-left transition-[transform,box-shadow,border-color] duration-[220ms] ease-out hover:-translate-y-[3px] hover:border-[#d9d3cb] hover:shadow-[0_14px_30px_rgba(28,25,22,0.12)]"
            onClick={() => setOpen(it)}
            title={`${it.nameZh} · ${it.nameEn}`}
          >
            <span className="block aspect-video w-full overflow-hidden bg-[#0e1012]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                className="block size-full object-contain transition-transform duration-500 ease-out group-hover:scale-[1.035]"
                src={it.image}
                alt={`${it.nameZh} 电影色调色卡`}
                loading="lazy"
                decoding="async"
              />
            </span>
            <span className="flex h-[7px] w-full flex-none" aria-hidden>
              {it.colors.map((c) => (
                <i key={c.hex + c.name} className="block h-full flex-1" style={{ background: c.hex }} />
              ))}
            </span>
            <span className="flex flex-col gap-[2px] px-3 pt-2.5 pb-3">
              <b className="text-[13px] font-semibold text-ink">{it.nameZh}</b>
              <em className="font-mono text-[10px] tracking-[.08em] text-[#9c968d] not-italic uppercase">
                {it.nameEn}
              </em>
              <small className="mt-0.5 text-[10.5px] text-[#b3aea6]">
                {it.no} · {it.category}
              </small>
            </span>
          </button>
        ))}
      </div>

      <p className="mx-auto mt-7 mb-0 max-w-[1560px] text-center font-mono text-[10.5px] tracking-[.04em] text-[#b3aea6]">
        已收录 {data.total} 位{data.skipped > 0 ? `，另有 ${data.skipped} 位素材待补` : ""} · 点开看完整色卡
      </p>

      {open && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-[rgba(14,13,12,0.74)] p-5 backdrop-blur-[6px]"
          role="dialog"
          aria-modal="true"
          aria-label={`${open.nameZh} 色卡`}
          onClick={() => setOpen(null)}
        >
          <div
            className="relative max-h-[92vh] w-full max-w-[min(1120px,94vw)] overflow-auto rounded-[10px] bg-white p-3 shadow-[0_30px_80px_rgba(0,0,0,0.4)]"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="absolute top-4 right-4 z-10 grid size-8 place-items-center rounded-full border-0 bg-[rgba(255,255,255,.9)] p-0 text-[#1b1917] transition-colors hover:bg-[#1b1917] hover:text-white"
              onClick={() => setOpen(null)}
              aria-label="关闭"
            >
              <X size={16} />
            </button>
            <div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                className="block w-full rounded-[6px]"
                src={open.image}
                alt={`${open.nameZh} 电影色调色卡`}
              />
            </div>
            <div className="mt-3 flex flex-wrap items-baseline gap-2 px-1">
              <div>
                <b className="text-[15px] font-bold text-ink">{open.nameZh}</b>
                <em className="ml-2 font-mono text-[10.5px] tracking-[.1em] text-[#9c968d] not-italic uppercase">
                  {open.nameEn}
                </em>
              </div>
              <span className="flex-1" />
              <small className="text-[11px] text-[#b3aea6]">
                {open.no} · {open.category}
                {open.nationality ? ` · ${open.nationality}` : ""}
                {open.years ? ` · ${open.years}` : ""}
              </small>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2 px-1 pb-1">
              {open.colors.map((c) => (
                <span
                  key={c.hex + c.name}
                  className="flex items-center gap-1.5 rounded-[6px] border border-[#ececec] px-2 py-1"
                >
                  <i
                    className="size-3.5 flex-none rounded-[3px] border border-[rgba(0,0,0,.08)]"
                    style={{ background: c.hex }}
                  />
                  <b className="text-[11px] font-medium text-ink">{c.name}</b>
                  <em className="font-mono text-[10px] text-[#a8a49d] not-italic">
                    {c.hex.toUpperCase()}
                  </em>
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
