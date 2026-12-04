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

type PromptBlock = { title: string; text: string };
type PromptGroup = { key: string; label: string; file: string; blocks: PromptBlock[] };

type Still = { src: string; label: string; kind: "sheet" | "frame"; w: number; h: number };
type StillsIndex = Record<string, Still[]>;

/** 每页 20 位，正好和源目录每个分类 20 位对齐 */
const PAGE_SIZE = 20;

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
  promptFile: string | null;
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
  const [stills, setStills] = useState<StillsIndex | null>(null);
  const [cat, setCat] = useState("all");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<DirectorItem | null>(null);
  const [promptGroups, setPromptGroups] = useState<PromptGroup[] | null>(null);
  const [promptTab, setPromptTab] = useState(0);
  const [copied, setCopied] = useState(false);
  const [view, setView] = useState<"palette" | "stills">("palette");
  const [stillIdx, setStillIdx] = useState(0);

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
    let alive = true;
    fetch("/directors/stills/index.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((s: StillsIndex) => alive && setStills(s))
      .catch(() => alive && setStills({}));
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

  /* 提示词单独存 JSON，点开卡片才取，避免 200 份提示词拖慢色卡墙首屏 */
  useEffect(() => {
    setPromptGroups(null);
    setPromptTab(0);
    setCopied(false);
    if (!open?.promptFile) return;
    let alive = true;
    fetch(open.promptFile)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((g: PromptGroup[]) => alive && setPromptGroups(g))
      .catch(() => alive && setPromptGroups([]));
    return () => {
      alive = false;
    };
  }, [open]);

  const items = useMemo(() => {
    if (!data) return [];
    return cat === "all" ? data.items : data.items.filter((i) => i.categoryId === cat);
  }, [data, cat]);

  const pageCount = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const pageNums = Array.from({ length: pageCount }, (_, i) => i + 1);
  const safePage = Math.min(page, pageCount);
  const paged = items.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const selectCat = (id: string) => {
    setCat(id);
    setPage(1);
  };

  const openStills = open ? stills?.[open.no] ?? [] : [];
  const activeStill = openStills[stillIdx] ?? openStills[0] ?? null;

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
            onClick={() => selectCat("all")}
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
                onClick={() => selectCat(c.id)}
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
        {paged.map((it) => (
          <button
            key={it.no}
            className="group flex flex-col overflow-hidden rounded-[7px] border border-[#ececec] bg-white p-0 text-left transition-[transform,box-shadow,border-color] duration-[220ms] ease-out hover:-translate-y-[3px] hover:border-[#d9d3cb] hover:shadow-[0_14px_30px_rgba(28,25,22,0.12)]"
            onClick={() => {
              setOpen(it);
              setStillIdx(0);
              setView(stills?.[it.no]?.length ? "stills" : "palette");
            }}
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
                {stills?.[it.no]?.length ? ` · ${stills[it.no].length} 帧` : ""}
              </small>
            </span>
          </button>
        ))}
      </div>

      {pageCount > 1 && (
        <div className="mx-auto mt-7 flex max-w-[1560px] flex-wrap items-center justify-center gap-1.5">
          <button
            type="button"
            disabled={safePage === 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="cursor-pointer rounded-full border border-[#e6e2dc] bg-white px-3 py-1.5 text-[12px] text-[#6f6a63] transition-colors hover:border-[#1b1917] hover:text-[#1b1917] disabled:cursor-not-allowed disabled:opacity-40"
          >
            上一页
          </button>
          {pageNums.map((n) => (
            <button
              key={n}
              type="button"
              aria-current={n === safePage}
              onClick={() => setPage(n)}
              className={`size-8 cursor-pointer rounded-full border text-[12px] transition-colors ${
                n === safePage
                  ? "border-[#1b1917] bg-[#1b1917] text-white"
                  : "border-[#e6e2dc] bg-white text-[#6f6a63] hover:border-[#1b1917] hover:text-[#1b1917]"
              }`}
            >
              {n}
            </button>
          ))}
          <button
            type="button"
            disabled={safePage === pageCount}
            onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
            className="cursor-pointer rounded-full border border-[#e6e2dc] bg-white px-3 py-1.5 text-[12px] text-[#6f6a63] transition-colors hover:border-[#1b1917] hover:text-[#1b1917] disabled:cursor-not-allowed disabled:opacity-40"
          >
            下一页
          </button>
          <span className="ml-2 font-mono text-[10.5px] tracking-[.04em] text-[#b3aea6]">
            {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, items.length)} / {items.length}
          </span>
        </div>
      )}

      <p className="mx-auto mt-7 mb-0 max-w-[1560px] text-center font-mono text-[10.5px] tracking-[.04em] text-[#b3aea6]">
        已收录 {data.total} 位{data.skipped > 0 ? `，另有 ${data.skipped} 位素材待补` : ""} · 点开看色卡与提示词
      </p>

      {open && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-[rgba(14,13,12,0.74)] p-4 backdrop-blur-[6px] max-[720px]:p-2"
          role="dialog"
          aria-modal="true"
          aria-label={`${open.nameZh} 色卡与提示词`}
          onClick={() => setOpen(null)}
        >
          <div
            className="relative flex max-h-[92vh] w-full max-w-[min(1240px,96vw)] flex-col overflow-hidden rounded-[12px] bg-white shadow-[0_30px_80px_rgba(0,0,0,0.4)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex-none border-b border-[#f0ece6] px-5 py-4 pr-14">
              <div className="font-mono text-[10px] tracking-[.28em] text-[#b3aea6]">
                DIRECTOR PALETTE · {open.no}
              </div>
              <h3 className="mt-1.5 mb-0 flex flex-wrap items-baseline gap-2 font-serif text-[20px] tracking-[.05em] text-[#1b1917]">
                {open.nameZh}
                <em className="font-mono text-[11px] tracking-[.08em] text-[#9c968d] not-italic uppercase">
                  {open.nameEn}
                </em>
              </h3>
              <div className="mt-1 text-[11px] text-[#b3aea6]">
                {open.category}
                {open.nationality ? ` · ${open.nationality}` : ""}
                {open.years ? ` · ${open.years}` : ""}
              </div>
            </div>

            <button
              className="absolute top-4 right-4 z-10 grid size-8 place-items-center rounded-full border-0 bg-[#f7f7f6] p-0 text-[#1b1917] transition-colors hover:bg-[#1b1917] hover:text-white"
              onClick={() => setOpen(null)}
              aria-label="关闭"
            >
              <X size={16} />
            </button>

            {/* 左边色卡，右边提示词 */}
            <div className="grid min-h-0 flex-1 gap-5 overflow-auto p-5 min-[900px]:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
              <div className="min-w-0">
                <div className="mb-2.5 flex gap-0.5 rounded-full bg-[#f7f7f6] p-[3px] w-fit" role="tablist" aria-label="图片类型">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={view === "stills"}
                    disabled={!openStills.length}
                    onClick={() => setView("stills")}
                    className={`cursor-pointer rounded-full border-0 px-3 py-[5px] text-[12px] transition-colors disabled:opacity-40 ${
                      view === "stills"
                        ? "bg-white text-[#1b1917] shadow-[0_1px_3px_rgba(28,25,22,.1)]"
                        : "bg-transparent text-[#7c776f] hover:text-[#1b1917]"
                    }`}
                  >
                    电影截图 {openStills.length ? `· ${openStills.length}` : ""}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={view === "palette"}
                    onClick={() => setView("palette")}
                    className={`cursor-pointer rounded-full border-0 px-3 py-[5px] text-[12px] transition-colors ${
                      view === "palette"
                        ? "bg-white text-[#1b1917] shadow-[0_1px_3px_rgba(28,25,22,.1)]"
                        : "bg-transparent text-[#7c776f] hover:text-[#1b1917]"
                    }`}
                  >
                    导演色卡
                  </button>
                </div>

                {view === "stills" && activeStill ? (
                  <>
                    <div className="overflow-hidden rounded-[7px] bg-[#0e1012]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img className="block w-full" src={activeStill.src} alt={`${open.nameZh} ${activeStill.label}`} />
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-[10.5px] text-[#b3aea6]">{activeStill.label}</span>
                      <span className="flex-none font-mono text-[10.5px] text-[#8f8a82]">
                        {stillIdx + 1} / {openStills.length}
                      </span>
                    </div>
                    <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                      {openStills.map((s, i) => (
                        <button
                          key={s.src}
                          type="button"
                          onClick={() => setStillIdx(i)}
                          aria-label={s.label}
                          aria-current={i === stillIdx}
                          className={`h-[52px] w-[72px] flex-none cursor-pointer overflow-hidden rounded-[5px] border-0 p-0 transition-opacity ${
                            i === stillIdx ? "ring-2 ring-[#b0392a] opacity-100" : "opacity-50 hover:opacity-85"
                          }`}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img className="size-full object-cover" src={s.src} alt="" loading="lazy" />
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="overflow-hidden rounded-[7px] bg-[#0e1012]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img className="block w-full" src={open.image} alt={`${open.nameZh} 电影色调色卡`} />
                  </div>
                )}

                <div className="mt-2.5 flex flex-wrap gap-1.5">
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

              <div className="flex min-w-0 flex-col gap-3">
                {promptGroups === null ? (
                  <div className="rounded-[8px] border border-[#eeeae3] bg-[#faf9f7] p-5 text-[12px] text-[#a8a49d]">
                    正在读取提示词…
                  </div>
                ) : promptGroups.length === 0 ? (
                  <div className="rounded-[8px] border border-[#eeeae3] bg-[#faf9f7] p-5 text-[12px] text-[#a8a49d]">
                    该导演暂无提示词文件
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex gap-0.5 rounded-full bg-[#f7f7f6] p-[3px]" role="tablist" aria-label="提示词类型">
                        {promptGroups.map((g, i) => (
                          <button
                            key={g.key}
                            type="button"
                            role="tab"
                            aria-selected={i === promptTab}
                            className={`cursor-pointer rounded-full border-0 px-3 py-[5px] text-[12px] transition-colors ${
                              i === promptTab
                                ? "bg-white text-[#1b1917] shadow-[0_1px_3px_rgba(28,25,22,.1)]"
                                : "bg-transparent text-[#7c776f] hover:text-[#1b1917]"
                            }`}
                            onClick={() => {
                              setPromptTab(i);
                              setCopied(false);
                            }}
                          >
                            {g.label}
                          </button>
                        ))}
                      </div>
                      <span className="flex-1" />
                      <button
                        type="button"
                        className="cursor-pointer rounded-full border border-[#e6e2dc] px-3 py-[5px] text-[11.5px] text-[#6f6a63] transition-colors hover:border-[#1b1917] hover:text-[#1b1917]"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(
                              promptGroups[promptTab].blocks.map((b) => b.text).join("\n\n")
                            );
                            setCopied(true);
                            window.setTimeout(() => setCopied(false), 1600);
                          } catch {
                            setCopied(false);
                          }
                        }}
                      >
                        {copied ? "已复制" : "复制全部"}
                      </button>
                    </div>
                    <div className="font-mono text-[10px] text-[#b3aea6]">
                      {promptGroups[promptTab].blocks.length} 段 · 来自 {promptGroups[promptTab].file}
                    </div>
                    <div className="flex flex-col gap-2.5">
                      {promptGroups[promptTab].blocks.map((b, i) => (
                        <div key={i} className="rounded-[8px] border border-[#eeeae3] bg-[#faf9f7] p-3">
                          <div className="mb-2 font-mono text-[10px] tracking-[.06em] text-[#a8a49d]">
                            {String(i + 1).padStart(2, "0")} · {b.title || "提示词"}
                          </div>
                          <pre className="m-0 whitespace-pre-wrap break-words font-mono text-[11px] leading-[1.75] text-[#4a4540]">
                            {b.text}
                          </pre>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
