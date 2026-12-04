"use client";

/**
 * 17 种打光的轮播对照。
 *
 * 这一组图是「同一张底图 + 17 种打光」的生成结果：人物、姿态、构图完全一致，
 * 只有光源方位、软硬、色温在变，所以可以直接左右切换做单变量对比。
 * 图片由 scripts/build-relight-skills.mjs 压好放在 public/relight/skills/<id>.webp，
 * 文件名就是 lib/lighting.ts 里的光型 id，不需要额外清单。
 *
 * 全部 17 张加起来只有 0.6 MB，因此一次性挂进 DOM 用 opacity 交叉淡入，
 * 切换没有白屏，也不需要预加载逻辑。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Pause, Play } from "lucide-react";
import { LIGHTING_PRESETS, type LightingPreset } from "@/lib/lighting";

const COUNT = LIGHTING_PRESETS.length;
const AUTOPLAY_MS = 5200;

function srcOf(p: LightingPreset) {
  return `/relight/skills/${p.id}.webp`;
}

/** 光源方位小图：把 preset.light 的归一化坐标画成画面里的一个点 */
function LightMap({ light }: { light: LightingPreset["light"] }) {
  const x = light.x * 100;
  const y = light.y * 100;
  return (
    <svg viewBox="0 0 100 100" className="size-[72px] flex-none rounded-[7px] bg-[#f2eee8]" aria-hidden>
      <circle cx="50" cy="52" r="18" fill="none" stroke="#ddd6cb" strokeWidth="1.4" />
      <line x1="50" y1="52" x2={x} y2={y} stroke="#b0392a" strokeWidth="1.2" strokeDasharray="3 3" opacity="0.55" />
      <circle cx={x} cy={y} r="11" fill="#b0392a" opacity="0.14" />
      <circle cx={x} cy={y} r="5" fill="#b0392a" />
    </svg>
  );
}

function Tags({ label, items }: { label: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 font-mono text-[10px] tracking-[.14em] text-[#b3aea6]">{label}</span>
      {items.map((t) => (
        <span
          key={t}
          className="rounded-full border border-[#eae5dd] px-2 py-[3px] text-[11.5px] whitespace-nowrap text-[#6f6a63]"
        >
          {t}
        </span>
      ))}
    </div>
  );
}

export function LightingCarousel() {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [hovering, setHovering] = useState(false);
  const [copied, setCopied] = useState(false);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const dragX = useRef<number | null>(null);

  const preset = LIGHTING_PRESETS[index];

  useEffect(() => setCopied(false), [index]);

  const copyPrompt = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(preset.prompt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }, [preset.prompt]);

  /** 自动轮播：悬停、失焦或用户手动切过之后停下来 */
  useEffect(() => {
    if (!playing || hovering) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setInterval(() => setIndex((v) => (v + 1) % COUNT), AUTOPLAY_MS);
    return () => window.clearInterval(t);
  }, [playing, hovering]);

  /** 缩略图条跟着当前项居中，只滚自己，不带动整页 */
  useEffect(() => {
    const strip = stripRef.current;
    const el = strip?.children[index] as HTMLElement | undefined;
    if (!strip || !el) return;
    strip.scrollTo({ left: el.offsetLeft - strip.clientWidth / 2 + el.clientWidth / 2, behavior: "smooth" });
  }, [index]);

  /** 手动切换：停掉自动播放，避免跟用户抢控制权 */
  const pick = useCallback((n: number) => {
    setIndex(((n % COUNT) + COUNT) % COUNT);
    setPlaying(false);
  }, []);

  const step = useCallback((dir: 1 | -1) => pick(index + dir), [index, pick]);

  return (
    <section
      id="lighting-skills"
      aria-roledescription="carousel"
      aria-label="17 种打光对照"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          step(-1);
        }
        if (e.key === "ArrowRight") {
          e.preventDefault();
          step(1);
        }
      }}
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
      className="border-b border-[#f0ece6] bg-white px-[30px] py-[78px] outline-none focus-visible:ring-2 focus-visible:ring-[#b0392a]/25 focus-visible:ring-inset max-[1080px]:px-4 max-[1080px]:py-14"
    >
      <div className="mx-auto w-full max-w-[1440px]">
        {/* 头部 */}
        <div className="mb-8 flex flex-wrap items-end justify-between gap-5">
          <div>
            <div className="font-mono text-[10.5px] tracking-[0.42em] text-[#b3aea6]">
              LIGHTING SKILLS · {COUNT}
            </div>
            <h2 className="mt-3 mb-0 font-serif text-[clamp(26px,3.1vw,42px)] leading-[1.35] font-medium tracking-[0.08em] text-[#1b1917]">
              同一张脸，十七束光
            </h2>
            <p className="mt-3 mb-0 max-w-[600px] text-[13px] leading-[1.85] text-[#8f8a82]">
              底图、姿态、构图完全一致，只换打光。左右切换，看同一张脸在不同光位下的明暗走向 ——
              这就是单变量对照。
            </p>
          </div>

          <div className="flex items-center gap-3.5">
            <div className="font-mono text-[11px] tracking-[0.16em] text-[#b3aea6]">
              <b className="text-[16px] font-semibold text-[#1b1917]">{String(index + 1).padStart(2, "0")}</b>
              <span className="mx-1.5 opacity-60">/</span>
              {COUNT}
            </div>
            <button
              type="button"
              onClick={() => setPlaying((v) => !v)}
              aria-label={playing ? "暂停轮播" : "继续轮播"}
              className="grid size-8 cursor-pointer place-items-center rounded-full border border-[#e6e2dc] bg-white p-0 text-[#6f6a63] transition-colors hover:border-[#1b1917] hover:text-[#1b1917]"
            >
              {playing ? <Pause size={13} strokeWidth={2} /> : <Play size={13} strokeWidth={2} />}
            </button>
          </div>
        </div>

        <div className="grid gap-8 min-[1081px]:grid-cols-[minmax(0,1fr)_352px] min-[1081px]:gap-11">
          {/* 舞台 */}
          <div className="min-w-0">
            <div
              onPointerDown={(e) => {
                dragX.current = e.clientX;
              }}
              onPointerUp={(e) => {
                if (dragX.current === null) return;
                const dx = e.clientX - dragX.current;
                dragX.current = null;
                if (Math.abs(dx) > 45) step(dx < 0 ? 1 : -1);
              }}
              onPointerCancel={() => {
                dragX.current = null;
              }}
              className="relative aspect-[4/3] w-full touch-pan-y overflow-hidden rounded-[14px] bg-[#0e1012] ring-1 ring-black/[0.06] select-none"
            >
              {LIGHTING_PRESETS.map((p, n) => (
                <img
                  key={p.id}
                  src={srcOf(p)}
                  alt={`${p.name}：${p.cue}`}
                  width={1024}
                  height={768}
                  draggable={false}
                  loading={n === 0 ? "eager" : "lazy"}
                  decoding="async"
                  className={`pointer-events-none absolute inset-0 size-full object-cover transition-opacity duration-[620ms] ease-out ${
                    n === index ? "opacity-100" : "opacity-0"
                  }`}
                />
              ))}

              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[42%] bg-[linear-gradient(to_top,rgba(0,0,0,0.74),rgba(0,0,0,0.28)_45%,transparent)]" />

              <div className="pointer-events-none absolute inset-x-5 bottom-4 flex items-end justify-between gap-4">
                <div className="min-w-0">
                  <div className="truncate font-mono text-[10px] tracking-[.24em] text-white/55 uppercase">
                    {preset.en}
                  </div>
                  <div className="mt-1 truncate font-serif text-[clamp(18px,2vw,24px)] tracking-[.06em] text-white">
                    {preset.name}
                  </div>
                </div>
                <div className="flex-none font-mono text-[10.5px] tracking-[.1em] text-white/45">
                  {String(index + 1).padStart(2, "0")} / {COUNT}
                </div>
              </div>

              <button
                type="button"
                onClick={() => step(-1)}
                aria-label="上一束光"
                className="absolute top-1/2 left-3 grid size-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full border-0 bg-black/35 p-0 text-white ring-1 ring-white/25 backdrop-blur-[3px] transition-colors hover:bg-black/60"
              >
                <ArrowLeft size={15} strokeWidth={2} />
              </button>
              <button
                type="button"
                onClick={() => step(1)}
                aria-label="下一束光"
                className="absolute top-1/2 right-3 grid size-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full border-0 bg-black/35 p-0 text-white ring-1 ring-white/25 backdrop-blur-[3px] transition-colors hover:bg-black/60"
              >
                <ArrowRight size={15} strokeWidth={2} />
              </button>
            </div>

            {/* 缩略图 */}
            <div
              ref={stripRef}
              className="mt-3.5 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {LIGHTING_PRESETS.map((p, n) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => pick(n)}
                  aria-label={p.name}
                  aria-current={n === index}
                  title={p.name}
                  className={`relative h-[52px] w-[70px] flex-none cursor-pointer overflow-hidden rounded-[6px] border-0 p-0 transition-all duration-200 ${
                    n === index
                      ? "ring-2 ring-[#1b1917] ring-offset-1 opacity-100"
                      : "opacity-40 hover:opacity-75"
                  }`}
                >
                  <img src={srcOf(p)} alt="" className="size-full object-cover" loading="lazy" />
                  <span className="absolute right-1 bottom-0.5 font-mono text-[8px] text-white/85 [text-shadow:0_1px_2px_rgba(0,0,0,.8)]">
                    {String(n + 1).padStart(2, "0")}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* 说明面板 */}
          <aside className="flex min-w-0 flex-col gap-5 min-[1081px]:pt-1">
            <div className="font-mono text-[10px] tracking-[.3em] text-[#c6c1b8]">
              SKILL {String(index + 1).padStart(2, "0")}
            </div>

            <div>
              <h3 className="m-0 font-serif text-[26px] leading-[1.3] font-medium tracking-[.05em] text-[#1b1917]">
                {preset.name}
              </h3>
              <div className="mt-1 font-mono text-[11px] tracking-[.1em] text-[#a8a49d] uppercase">{preset.en}</div>
            </div>

            <p className="m-0 text-[13px] leading-[1.9] text-[#6f6a63]">{preset.cue}</p>

            <div className="flex items-center gap-4 rounded-[10px] border border-[#eeeae3] bg-[#faf9f7] p-3.5">
              <LightMap light={preset.light} />
              <div className="min-w-0">
                <div className="font-mono text-[10px] tracking-[.14em] text-[#b3aea6]">光源方位</div>
                <div className="mt-1 text-[12px] leading-[1.65] text-[#6f6a63]">
                  主光位于画面 <b className="font-medium text-[#1b1917]">{posOf(preset)}</b>
                  <br />
                  适合{preset.best}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2.5 border-t border-[#f0ece6] pt-4">
              <Tags label="场景" items={preset.scenes} />
              <Tags label="类型" items={preset.genres} />
              <Tags label="情绪" items={preset.emotions} />
            </div>

            <div className="border-t border-[#f0ece6] pt-4">
              <div className="flex items-center justify-between gap-3">
                <span className="font-mono text-[10px] tracking-[.14em] text-[#b3aea6]">光线描述</span>
                <button
                  type="button"
                  onClick={copyPrompt}
                  className="cursor-pointer rounded-full border border-[#eae5dd] px-2.5 py-[3px] text-[11px] text-[#6f6a63] transition-colors hover:border-[#1b1917] hover:text-[#1b1917]"
                >
                  {copied ? "已复制" : "复制"}
                </button>
              </div>
              <p className="mt-2 mb-0 text-[12px] leading-[1.9] text-[#8f8a82]">{preset.prompt}</p>
            </div>

            <div className="mt-auto flex items-center gap-2 font-mono text-[10px] tracking-[.06em] text-[#b3aea6]">
              <span>← → 切换</span>
              <span className="size-[3px] rounded-full bg-[#d8d3cb]" />
              <span>拖动画面也可切换</span>
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}

/** 把归一化坐标说成人话 */
function posOf(p: LightingPreset) {
  const { x, y } = p.light;
  const col = x < 0.34 ? "左侧" : x > 0.66 ? "右侧" : "中间";
  const row = y < 0.32 ? "偏上" : y > 0.68 ? "偏下" : "中部";
  if (col === "中间" && row === "中部") return "正中";
  if (col === "中间") return `正${row === "偏上" ? "上方" : "下方"}`;
  return `${col}${row}`;
}
