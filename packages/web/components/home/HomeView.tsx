"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { api, assetUrl, codeOf, fmtBytes, refUrl } from "@/lib/api";
import type { CaseItem, CasesDoc, GalleryDoc, GalleryEntry, LightboxItem, RefsDoc, TplItem, TplsDoc } from "@/lib/types";
import { Lightbox } from "@/components/Lightbox";
import { MediaCard } from "@/components/MediaCard";
import { TemplateCover } from "@/components/library/TemplateCover";
import { ReactionButtons } from "@/components/ReactionButtons";
import { useToast } from "@/components/Toast";

type Kind = "reco" | "latest" | "tpl" | "case" | "ref";

type Card =
  | { kind: "tpl"; key: string; code: string; title: string; desc: string; img: string; aspect: string; meta: string; tpl: TplItem }
  | { kind: "case"; key: string; code: string; title: string; desc: string; img: string; aspect: string; meta: string }
  | { kind: "ref"; key: string; code: string; title: string; desc: string; img: string; aspect: string; meta: string }
  | { kind: "asset"; key: string; code: string; title: string; desc: string; img: string; aspect: string; meta: string; entry: GalleryEntry };

const TABS: [Kind, string][] = [
  ["reco", "推荐"],
  ["latest", "最新"],
  ["tpl", "模板"],
  ["case", "案例"],
  ["ref", "版式"],
];

const QUICK: [string, string][] = [
  ["照片改造", "photo"],
  ["手绘插画", "handdrawn"],
  ["漫画分格", "comic"],
  ["知识图解", "knowledge"],
  ["杂志海报", "magazine"],
  ["电商产品", "product"],
  ["3D 手办", "figurine"],
  ["表情包", "sticker"],
];

const CASE_CAT: Record<string, string> = {
  photo: "照片",
  handdrawn: "手绘",
  magazine: "杂志海报",
  knowledge: "知识图解",
  figurine: "3D 手办",
  sticker: "表情",
  illustration: "插画",
  product: "产品",
  comic: "漫画",
};

/** 这张图能不能二次创作，以及带去创作台的 remix 参数（与图库一致） */
function remixArg(c: Card): string | null {
  if (c.kind === "tpl") return `tpl:${encodeURIComponent(c.code)}`;
  if (c.kind === "case") return `case:${encodeURIComponent(c.code)}`;
  if (c.kind === "ref") return `ref:${encodeURIComponent(c.code)}`;
  if (c.kind === "asset") return `asset:${encodeURIComponent(c.entry.id)}`;
  return null;
}

const PAGE_STEP = 48;
const MAX_STEP = 480;
const LATEST_FETCH = 200;

export function HomeView() {
  const router = useRouter();
  const { toast, toastView } = useToast();

  // 服务端分页：只保留当前窗口的数据，不再一次性拉 2040 条
  const [tpls, setTpls] = useState<{ items: TplItem[]; total: number }>({ items: [], total: 0 });
  const [cases, setCases] = useState<{ items: CaseItem[]; total: number }>({ items: [], total: 0 });
  const [refs, setRefs] = useState<RefsDoc | null>(null);
  const [assets, setAssets] = useState<GalleryEntry[]>([]);

  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<Kind>("reco");
  const [cat, setCat] = useState("all");
  const [limit, setLimit] = useState(PAGE_STEP);
  const [loading, setLoading] = useState(true);
  const [lb, setLb] = useState<{ items: LightboxItem[]; index: number } | null>(null);

  // 版式清单只有 170 条，单独拉一次即可
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await api<RefsDoc>("/references");
        if (alive) setRefs(r);
      } catch (e) {
        if (alive) toast(`版式清单加载失败：${(e as Error).message}`, true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [toast]);

  // 模板 / 案例按 q + category + limit 走服务端；版式与我的作品在本地分页
  useEffect(() => {
    if (kind === "ref" && !refs) return;
    let alive = true;
    setLoading(true);
    (async () => {
      const params = new URLSearchParams();
      const q = query.trim();
      if (q) params.set("q", q);
      if (cat !== "all") params.set("category", cat);
      params.set("limit", String(Math.min(limit, MAX_STEP)));
      try {
        if (kind === "tpl" || kind === "reco") {
          const d = await api<TplsDoc>(`/templates?${params.toString()}`);
          if (alive) setTpls({ items: d.items, total: d.total ?? d.items.length });
        }
        if (kind === "case" || kind === "reco") {
          const d = await api<CasesDoc>(`/cases?${params.toString()}`);
          if (alive) setCases({ items: d.items, total: d.total ?? d.count });
        }
        if (kind === "latest") {
          const g = await api<GalleryDoc>(`/gallery?limit=${LATEST_FETCH}`);
          if (alive) setAssets((g.entries || []).filter((e) => e.media === "image" && String(e.mime || "").startsWith("image/")));
        }
      } catch (e) {
        if (alive) toast(`灵感库加载失败：${(e as Error).message}`, true);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [kind, cat, query, limit, refs, toast]);

  const tplCards = useMemo<Card[]>(
    () =>
      // CS 系列是从案例派生的同图模板，已经由「案例」tab 展示；这里只留真正手写的提示词模板
      tpls.items
        .filter((t) => t.category !== "case")
        .map((t) => ({
          kind: "tpl",
          key: `tpl-${t.code}`,
          code: t.code,
          title: t.title,
          desc: t.desc,
          img: (t.thumbs && t.thumbs[0]) || (t.image ? refUrl(t.image) : ""),
          aspect: t.aspect,
          meta: `${t.category} · ${t.aspect} · ${t.actionId}`,
          tpl: t,
        })),
    [tpls.items],
  );

  const caseCards = useMemo<Card[]>(
    () =>
      cases.items.map((c) => ({
        kind: "case",
        key: `case-${c.id}-${c.source}`,
        code: c.id,
        title: c.title || c.id,
        desc: c.prompt || "",
        img: refUrl(c.file),
        aspect: c.w && c.h ? `${c.w}:${c.h}` : "1:1",
        meta: `${CASE_CAT[c.category] || c.category} · ${c.source}`,
      })),
    [cases.items],
  );

  const refCards = useMemo<Card[]>(() => {
    if (!refs) return [];
    return refs.types.map((t) => ({
      kind: "ref",
      key: `ref-${t.code}`,
      code: t.code,
      title: t.title,
      desc: t.desc,
      img: refUrl(`cases/handraw/types/${t.file}`),
      aspect: t.aspect,
      meta: `版式 · ${t.category} · ${t.aspect}`,
    }));
  }, [refs]);

  const assetCards = useMemo<Card[]>(
    () =>
      assets.map((e, i) => ({
        kind: "asset",
        key: `asset-${e.id}`,
        code: codeOf(i),
        title: e.note || e.actionId || e.kind,
        desc: "",
        img: assetUrl(e.id),
        aspect: e.width && e.height ? `${e.width}:${e.height}` : "1:1",
        meta: `我的作品 · ${fmtBytes(e.bytes)}`,
        entry: e,
      })),
    [assets],
  );

  const q = query.trim().toLowerCase();

  /** 当前 tab 的完整列表（模板/案例已由服务端按 q+cat 过滤） */
  const rows = useMemo<Card[]>(() => {
    if (kind === "tpl") return tplCards;
    if (kind === "case") return caseCards;
    if (kind === "ref") return q ? refCards.filter((c) => `${c.code} ${c.title} ${c.desc}`.toLowerCase().includes(q)) : refCards;
    if (kind === "latest") {
      const list = q ? assetCards.filter((c) => `${c.code} ${c.title} ${c.meta}`.toLowerCase().includes(q)) : assetCards;
      return list.slice(0, limit);
    }
    // 推荐：模板 + 案例交错，兼顾「能直接用的」和「好看的样张」
    const mix: Card[] = [];
    const n = Math.max(tplCards.length, caseCards.length);
    for (let i = 0; i < n; i++) {
      if (tplCards[i]) mix.push(tplCards[i]);
      if (caseCards[i]) mix.push(caseCards[i]);
    }
    return mix.slice(0, limit);
  }, [kind, tplCards, caseCards, refCards, assetCards, limit, q]);

  const visible = rows;

  const total =
    kind === "tpl"
      ? tpls.total
      : kind === "case"
        ? cases.total
        : kind === "ref"
          ? rows.length
          : kind === "reco"
            ? tpls.total + cases.total
            : assets.length;

  const count = kind === "ref" || kind === "latest" ? rows.length : total;
  const hasMore = visible.length < Math.min(total, MAX_STEP) && visible.length < total;

  const lbItems = useMemo<LightboxItem[]>(
    () => visible.filter((c) => c.img).map((c) => ({ src: c.img, caption: `${c.code} · ${c.title}` })),
    [visible],
  );

  function search(next?: string) {
    setQuery(next ?? input);
    setLimit(PAGE_STEP);
  }

  function chooseKind(k: Kind) {
    setKind(k);
    setCat("all");
    setLimit(PAGE_STEP);
  }

  function open(c: Card) {
    if (c.kind === "tpl") {
      router.push(`/create?tpl=${encodeURIComponent(c.code)}`);
      return;
    }
    if (c.kind === "asset") {
      router.push(`/tools?id=${encodeURIComponent(c.entry.id)}`);
      return;
    }
    const idx = lbItems.findIndex((x) => x.src === c.img);
    setLb({ items: lbItems, index: Math.max(0, idx) });
  }

  return (
    <section className="home">
      <div className="hero">
        <div className="hero-main">
          <div className="kicker">MILKTEA · 发现 / 创作 / 交流</div>
          <h1>看见灵感，做出自己的图片。</h1>
          <p className="hero-sub">从模板与案例里找到方向，填上你要的主体，一键生成同款。</p>
        </div>
        <Link className="hero-cta" href="/create">
          开始创作 <span>↗</span>
        </Link>
      </div>

      <div className="searchrow">
        <form
          className="searchbox"
          onSubmit={(e) => {
            e.preventDefault();
            search();
          }}
        >
          <span className="sicon">⌕</span>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="搜索模板、画风、版式、案例…"
            aria-label="搜索"
          />
          <button className="primary" type="submit">
            搜索
          </button>
        </form>
        <div className="tabs">
          {TABS.map(([k, label]) => (
            <button key={k} className={`tab${kind === k ? " on" : ""}`} onClick={() => chooseKind(k)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="quickrow">
        <span className="quicklabel">快速做一张</span>
        {QUICK.map(([label, id]) => (
          <button
            key={id}
            className={`quick${kind === "tpl" && cat === id ? " on" : ""}`}
            onClick={() => {
              setKind("tpl");
              setCat(id);
              setLimit(PAGE_STEP);
            }}
          >
            {label}
          </button>
        ))}
        {cat !== "all" && (
          <button className="quick reset" onClick={() => setCat("all")}>
            清除筛选 ×
          </button>
        )}
      </div>

      <div className="secthead">
        <h2>{query ? `“${query}” 的结果` : kind === "reco" ? "发现值得复刻的灵感" : kind === "latest" ? "我最近生成的作品" : TABS.find(([k]) => k === kind)?.[1]}</h2>
        <span className="sectcount">已找到 {count} 条内容</span>
      </div>

      <div className="masonry">
        {visible.map((c) => (
          <MediaCard
            key={c.key}
            code={c.code}
            title={c.title}
            img={c.img}
            cover={
              c.kind === "tpl" ? (
                <TemplateCover
                  code={c.code}
                  title={c.title}
                  structure={c.tpl?.structure}
                  light={c.tpl?.light}
                  palette={c.tpl?.palette}
                />
              ) : undefined
            }
            aspect={c.aspect}
            meta={c.meta}
            tagLabel={c.kind === "tpl" ? "模板" : c.kind === "case" ? "案例" : c.kind === "ref" ? "版式" : "我的"}
            tagTone={c.kind === "tpl" ? "tpl" : c.kind === "asset" ? "mine" : c.kind}
            onCard={() => open(c)}
            onOpenImage={c.img ? () => open(c) : undefined}
            actions={
              <>
                {c.img && remixArg(c) && (
                  <button
                    className="actbtn primary"
                    title="用这张图的参数做二次创作"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      router.push(`/create?remix=${remixArg(c)}`);
                    }}
                  >
                    二次创作
                  </button>
                )}
                {c.kind === "tpl" && (
                  <button
                    className="actbtn"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      router.push(`/create?tpl=${encodeURIComponent(c.code)}`);
                    }}
                  >
                    用模板 →
                  </button>
                )}
                <ReactionButtons kind={c.kind} id={c.code} />
              </>
            }
          />
        ))}
        {loading && !visible.length && <div className="empty">加载中…</div>}
        {!loading && !visible.length && <div className="empty">没有匹配的内容，换个关键词试试。</div>}
      </div>

      {hasMore && (
        <div className="morewrap">
          <button className="ghost" onClick={() => setLimit((n) => Math.min(n + PAGE_STEP, MAX_STEP))} disabled={loading}>
            {loading ? "加载中…" : `加载更多（还有 ${Math.max(0, Math.min(total, MAX_STEP) - visible.length)} 条）`}
          </button>
        </div>
      )}

      {lb && <Lightbox items={lb.items} index={lb.index} onIndex={(i) => setLb({ ...lb, index: i })} onClose={() => setLb(null)} />}
      {toastView}
    </section>
  );
}
