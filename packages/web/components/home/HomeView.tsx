"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { api, assetUrl, codeOf, fmtBytes, refUrl } from "@/lib/api";
import type { CasesDoc, GalleryDoc, GalleryEntry, LightboxItem, RefsDoc, TplItem, TplsDoc } from "@/lib/types";
import { Lightbox } from "@/components/Lightbox";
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

const ratioOf = (aspect: string) => {
  const [a, b] = aspect.split(":").map(Number);
  return a > 0 && b > 0 ? a / b : 1;
};

const PAGE_STEP = 48;

export function HomeView() {
  const router = useRouter();
  const { toast, toastView } = useToast();
  const [tpls, setTpls] = useState<TplsDoc | null>(null);
  const [cases, setCases] = useState<CasesDoc | null>(null);
  const [refs, setRefs] = useState<RefsDoc | null>(null);
  const [assets, setAssets] = useState<GalleryEntry[]>([]);
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<Kind>("reco");
  const [cat, setCat] = useState("all");
  const [limit, setLimit] = useState(PAGE_STEP);
  const [lb, setLb] = useState<{ items: LightboxItem[]; index: number } | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [t, c, r, g] = await Promise.all([
          api<TplsDoc>("/templates"),
          api<CasesDoc>("/cases"),
          api<RefsDoc>("/references"),
          api<GalleryDoc>("/gallery?limit=40"),
        ]);
        if (!alive) return;
        setTpls(t);
        setCases(c);
        setRefs(r);
        setAssets((g.entries || []).filter((e) => e.media === "image" && String(e.mime || "").startsWith("image/")));
      } catch (e) {
        if (alive) toast(`灵感库加载失败：${(e as Error).message}`, true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [toast]);

  const tplCards = useMemo<Card[]>(() => {
    if (!tpls) return [];
    return tpls.items.map((t) => ({
      kind: "tpl",
      key: `tpl-${t.code}`,
      code: t.code,
      title: t.title,
      desc: t.desc,
      img: (t.thumbs && t.thumbs[0]) || (t.image ? refUrl(t.image) : ""),
      aspect: t.aspect,
      meta: `${t.category === "case" ? "案例模板" : t.category} · ${t.aspect} · ${t.actionId}`,
      tpl: t,
    }));
  }, [tpls]);

  const caseCards = useMemo<Card[]>(() => {
    if (!cases) return [];
    return cases.items.map((c) => ({
      kind: "case",
      key: `case-${c.id}-${c.source}`,
      code: c.id,
      title: c.title || c.id,
      desc: c.prompt || "",
      img: refUrl(c.file),
      aspect: c.w && c.h ? `${c.w}:${c.h}` : "1:1",
      meta: `${CASE_CAT[c.category] || c.category} · ${c.source}`,
    }));
  }, [cases]);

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

  const all = useMemo<Card[]>(() => {
    if (kind === "tpl") return tplCards;
    if (kind === "case") return caseCards;
    if (kind === "ref") return refCards;
    if (kind === "latest") return assetCards;
    // 推荐：模板 + 案例交错，兼顾「能直接用的」和「好看的样张」
    const mix: Card[] = [];
    for (let i = 0; i < 24; i++) {
      if (tplCards[i]) mix.push(tplCards[i]);
      if (caseCards[i * 3]) mix.push(caseCards[i * 3]);
    }
    return mix;
  }, [kind, tplCards, caseCards, refCards, assetCards]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = all;
    if (cat !== "all") {
      if (kind === "tpl") list = tplCards.filter((c) => (c.kind === "tpl" ? c.tpl.category : "") === cat);
      else if (kind === "case") list = caseCards.filter((c) => (cases?.items.find((x) => `case-${x.id}-${x.source}` === c.key)?.category || "") === cat);
    }
    if (!q) return list;
    return list.filter((c) => {
      if (c.kind === "tpl") {
        const t = c.tpl;
        return `${t.code} ${t.title} ${t.desc} ${t.template} ${(t.keywords || []).join(" ")}`.toLowerCase().includes(q);
      }
      return `${c.code} ${c.title} ${c.desc} ${c.meta}`.toLowerCase().includes(q);
    });
  }, [all, cat, kind, query, tplCards, caseCards, cases]);

  const visible = rows.slice(0, limit);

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

  const count = rows.length;

  return (
    <section className="home">
      <div className="hero">
        <div className="hero-main">
          <div className="kicker">MEDIAFORGE · 发现 / 创作 / 交流</div>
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
          <article key={c.key} className="fcard" onClick={() => open(c)}>
            <div className="fshot" style={{ aspectRatio: String(ratioOf(c.aspect)) }}>
              {c.img ? <img src={c.img} alt={c.title} loading="lazy" /> : <span className="fph">无预览</span>}
              {c.kind === "tpl" && <span className="flaunch">用这个模板 →</span>}
            </div>
            <div className="fcap">
              <div className="ftitle">
                <span className="fcode">{c.code}</span>
                <span className="fname" title={c.title}>
                  {c.title}
                </span>
              </div>
              <div className="fmeta">
                <span>{c.meta}</span>
                {c.kind === "tpl" ? <span className="ftag">模板</span> : c.kind === "case" ? <span className="ftag case">案例</span> : c.kind === "ref" ? <span className="ftag ref">版式</span> : <span className="ftag mine">我的</span>}
              </div>
            </div>
          </article>
        ))}
        {!visible.length && <div className="empty">没有匹配的内容，换个关键词试试。</div>}
      </div>

      {visible.length < count && (
        <div className="morewrap">
          <button className="ghost" onClick={() => setLimit((n) => n + PAGE_STEP)}>
            加载更多（还有 {count - visible.length} 条）
          </button>
        </div>
      )}

      {lb && <Lightbox items={lb.items} index={lb.index} onIndex={(i) => setLb({ ...lb, index: i })} onClose={() => setLb(null)} />}
      {toastView}
    </section>
  );
}
