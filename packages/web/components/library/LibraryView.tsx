"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, refUrl } from "@/lib/api";
import type { CaseItem, CaseSource, LightboxItem, RefType, TplItem } from "@/lib/types";
import { Lightbox } from "@/components/Lightbox";
import { MediaCard } from "@/components/MediaCard";
import { PromptDialog, type PromptDialogData } from "@/components/library/PromptDialog";
import { TemplateCover } from "@/components/library/TemplateCover";
import { ReactionButtons } from "@/components/ReactionButtons";
import { useToast } from "@/components/Toast";

const REF_CAT_LABEL: Record<string, string> = {
  social: "社媒卡",
  infographic: "信息图",
  comic: "漫画分镜",
  ip: "IP 设计",
  ecommerce: "电商",
};

const CASE_CAT_LABEL: Record<string, string> = {
  photo: "照片",
  handdrawn: "手绘",
  magazine: "杂志海报",
  knowledge: "知识图解",
  figurine: "3D手办",
  sticker: "表情",
  illustration: "插画",
  product: "产品",
  comic: "漫画",
};

const LIB_KIND: [string, string][] = [
  ["all", "全部"],
  ["ref", "版式参考"],
  ["tpl", "提示词模板"],
  ["case", "案例样张"],
];
const LIB_KIND_SHORT: Record<string, string> = { ref: "版式", tpl: "模板", case: "样张" };

/** 案例样张没有 actionId：按分类给默认组合，与 skill 包里的 CASE_DEFAULTS 保持一致 */
const CASE_COMBO: Record<string, { actionId: string; specId: string }> = {
  illustration: { actionId: "A-001", specId: "SP-01" },
  knowledge: { actionId: "A-001", specId: "SP-03" },
  handdrawn: { actionId: "A-001", specId: "SP-02" },
  sticker: { actionId: "A-001", specId: "SP-01" },
  magazine: { actionId: "A-001", specId: "SP-03" },
  figurine: { actionId: "A-001", specId: "SP-01" },
  photo: { actionId: "A-002", specId: "SP-02" },
  comic: { actionId: "A-001", specId: "SP-02" },
  product: { actionId: "A-002", specId: "SP-01" },
};

type LibItem = {
  kind: "ref" | "tpl" | "case";
  code: string;
  cat: string;
  catKey: string;
  catTitle: string;
  title: string;
  img: string;
  aspect: string;
  ref?: RefType;
  tpl?: TplItem;
  kase?: CaseItem;
};

type LibDoc = {
  items: LibItem[];
  total: number;
  offset: number;
  limit: number;
  facets: Record<string, number>;
  catCounts: Record<string, number>;
  catTitles?: Record<string, string>;
  sources: CaseSource[];
};

const PAGE = 120;

/** 与首页卡片一致：按图片真实比例排版，缺失比例时回退到 1:1 */
type Selection =
  | { kind: "ref"; data: RefType }
  | { kind: "tpl"; data: TplItem }
  | { kind: "case"; data: CaseItem }
  | null;

export function LibraryView() {
  const router = useRouter();
  const { toast, toastView } = useToast();
  const [doc, setDoc] = useState<LibDoc | null>(null);
  const [kind, setKind] = useState("all");
  const [cat, setCat] = useState("all");
  const [query, setQuery] = useState("");
  const [zoom, setZoom] = useState(1);
  const [limit, setLimit] = useState(PAGE);
  const [loading, setLoading] = useState(true);
  const [sel, setSel] = useState<Selection>(null);
  const [lb, setLb] = useState<{ items: LightboxItem[]; index: number } | null>(null);
  const [pd, setPd] = useState<PromptDialogData | null>(null);

  useEffect(() => {
    let alive = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      const params = new URLSearchParams({ kind, cat: cat === "all" ? "all" : cat, limit: String(limit) });
      const q = query.trim();
      if (q) params.set("q", q);
      try {
        const d = await api<LibDoc>(`/library?${params.toString()}`);
        if (alive) setDoc(d);
      } catch (e) {
        if (alive) toast(`图库加载失败：${(e as Error).message}`, true);
      } finally {
        if (alive) setLoading(false);
      }
    }, query.trim() ? 300 : 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [kind, cat, query, limit, toast]);

  const items = doc?.items ?? [];
  const total = doc?.total ?? 0;
  const slice = items;
  const kindCount = doc?.facets ?? {};
  const sources = doc?.sources ?? [];

  const catDefs = useMemo(() => {
    const counts = doc?.catCounts ?? {};
    const defs: [string, string][] = [["all", "全部"]];
    for (const [key, n] of Object.entries(counts)) {
      if (key === "all" || !n) continue;
      const label = doc?.catTitles?.[key] || (key.startsWith("ref:") ? REF_CAT_LABEL[key.slice(4)] || key.slice(4) : key);
      defs.push([key, label]);
    }
    return { defs, counts };
  }, [doc?.catCounts, doc?.catTitles]);

  const zoomList = useMemo<LightboxItem[]>(
    () =>
      items
        // 模板卡不显示图片，也就不用进大图轮播，避免和借用的案例图串位
        .filter((x) => x.img && x.kind !== "tpl")
        .map((x) => ({ src: x.img, caption: `${LIB_KIND_SHORT[x.kind]} · ${x.code} · ${x.title}` })),
    [items],
  );

  const openLb = useCallback(
    (src: string, list: LightboxItem[], fallbackCaption: string) => {
      const idx = list.findIndex((x) => x.src === src);
      setLb({ items: list.length ? list : [{ src, caption: fallbackCaption }], index: idx >= 0 ? idx : 0 });
    },
    [],
  );

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${label}已复制`);
    } catch {
      toast("复制失败，请手动选中", true);
    }
  };

  /** 带着这张图的参数去创作台做二次创作：版式 / 画风 / 提示词都会跟过去 */
  const remix = (kind: "ref" | "tpl" | "case", code: string) =>
    router.push(`/create?remix=${kind}:${encodeURIComponent(code)}`);

  /** 图片角上的「提示词」弹框：正文取模板 / 样张，版式只有组合 */
  const pdOf = (x: LibItem): PromptDialogData => {
    const base: PromptDialogData = {
      code: x.code,
      title: x.title,
      kindLabel: LIB_KIND_SHORT[x.kind],
      aspect: x.aspect,
      prompt: "",
      onRemix: () => {
        setPd(null);
        remix(x.kind, x.code);
      },
    };
    if (x.kind === "tpl" && x.tpl) {
      return { ...base, prompt: x.tpl.template, actionId: x.tpl.actionId, specId: x.tpl.specId };
    }
    if (x.kind === "case" && x.kase) {
      const combo = CASE_COMBO[x.kase.category] ?? { actionId: "A-001", specId: "SP-01" };
      return { ...base, code: x.kase.id, title: x.kase.title || x.kase.id, prompt: x.kase.prompt || "", ...combo };
    }
    if (x.kind === "ref" && x.ref) {
      return {
        ...base,
        prompt: x.ref.prompt || x.ref.desc || "",
        actionId: x.ref.actionId,
        specId: x.ref.specId,
      };
    }
    return base;
  };

  const desc = query.trim()
    ? `筛出 ${total} 条（版式 ${kind === "ref" ? total : kindCount.ref || 0} · 模板 ${kind === "tpl" ? total : kindCount.tpl || 0} · 样张 ${kind === "case" ? total : kindCount.case || 0}），卡片下方点「二次创作」可沿用参数，点图放大，点标题看详情。`
    : `版式参考 ${kindCount.ref || 0} 张（看结构）· 提示词模板 ${kindCount.tpl || 0} 条（看写法）· 案例样张 ${kindCount.case || 0} 张（看真实成品），混在一个网格里筛；卡片下方点「二次创作」即可沿用选中图的参数换自己的产品。`;

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <h1>图库</h1>
          <p className="desc">{desc}</p>
        </div>
        <span className="spacer" />
        <div className="seg">
          <button className={zoom === 1 ? "on" : ""} onClick={() => setZoom(1)}>
            1x
          </button>
          <button className={zoom === 2 ? "on" : ""} onClick={() => setZoom(2)}>
            2x
          </button>
        </div>
      </div>

      <div className="libsearch">
        <input
          type="search"
          placeholder="搜编号、标题、关键词、提示词片段…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(PAGE);
          }}
        />
        <button
          className="ghost"
          onClick={() => {
            setQuery("");
            setKind("all");
            setCat("all");
            setLimit(PAGE);
          }}
        >
          清空
        </button>
      </div>

      <div className="filters">
        {LIB_KIND.map(([k, label]) => (
          <button
            key={k}
            className={`chipbtn${kind === k ? " on" : ""}`}
            onClick={() => {
              setKind(k);
              setCat("all");
              setLimit(PAGE);
            }}
          >
            {label}
            <span className="c">{kindCount[k] || 0}</span>
          </button>
        ))}
      </div>

      <div className="filters">
        {catDefs.defs.map(([k, label]) => (
          <button
            key={k}
            className={`chipbtn${cat === k ? " on" : ""}`}
            onClick={() => {
              setCat(k);
              setLimit(PAGE);
            }}
          >
            {label}
            <span className="c">{catDefs.counts[k] || 0}</span>
          </button>
        ))}
      </div>

      <div className={`masonry libmasonry${zoom === 2 ? " big" : ""}`} style={{ marginTop: 4 }}>
        {!loading && !slice.length && <div className="empty">没有匹配的条目。</div>}
        {slice.map((x) => {
          const on =
            (sel?.kind === "ref" && sel.data.code === x.code && x.kind === "ref") ||
            (sel?.kind === "tpl" && sel.data.code === x.code && x.kind === "tpl") ||
            (sel?.kind === "case" && sel.data.id === x.code && x.kind === "case");
          return (
            <MediaCard
              key={`${x.kind}-${x.code}`}
              code={x.code}
              title={x.title}
              img={x.img || undefined}
              cover={
                x.kind === "tpl" ? (
                  <TemplateCover
                    code={x.code}
                    title={x.title}
                    structure={x.tpl?.structure}
                    light={x.tpl?.light}
                    palette={x.tpl?.palette}
                  />
                ) : undefined
              }
              aspect={x.aspect}
              meta={`${x.catTitle || x.cat || LIB_KIND_SHORT[x.kind]} · ${x.aspect || "1:1"}`}
              tagLabel={LIB_KIND_SHORT[x.kind]}
              tagTone={x.kind}
              active={on}
              onCard={() => {
                if (x.kind === "ref" && x.ref) setSel({ kind: "ref", data: x.ref });
                else if (x.kind === "tpl" && x.tpl) setSel({ kind: "tpl", data: x.tpl });
                else if (x.kind === "case" && x.kase) setSel({ kind: "case", data: x.kase });
              }}
              onOpenImage={
                x.img
                  ? () => openLb(x.img, zoomList, `${LIB_KIND_SHORT[x.kind]} · ${x.code} · ${x.title}`)
                  : undefined
              }
              actions={
                <>
                  {x.kind === "tpl" && (
                    <Link
                      className="actbtn"
                      title="打开模板详情页（可分享链接）"
                      href={`/templates/${encodeURIComponent(x.code)}`}
                      onClick={(ev) => ev.stopPropagation()}
                    >
                      详情
                    </Link>
                  )}
                  <button
                    className="actbtn pdbtn"
                    title="看这条的提示词与用法"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setPd(pdOf(x));
                    }}
                  >
                    提示词
                  </button>
                  {x.img && (
                    <button
                      className="actbtn primary"
                      title="用这张图的参数做二次创作"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        remix(x.kind, x.code);
                      }}
                    >
                      二次创作
                    </button>
                  )}
                  {x.img && (
                    <button
                      className="actbtn icon"
                      aria-label="放大查看"
                      title="放大查看"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        openLb(x.img, zoomList, `${LIB_KIND_SHORT[x.kind]} · ${x.code} · ${x.title}`);
                      }}
                    >
                      ⤢
                    </button>
                  )}
                  <ReactionButtons kind={x.kind} id={x.code} />
                </>
              }
            />
          );
        })}
      </div>

      {!loading && total > slice.length && (
        <div className="row" style={{ marginTop: 14 }}>
          <button className="ghost" onClick={() => setLimit((n) => n + PAGE)}>
            加载更多（已显示 {slice.length} / {total}）
          </button>
        </div>
      )}
      {loading && <div className="hint" style={{ marginTop: 10 }}>加载中…</div>}

      {sel?.kind === "ref" && (
        <div className="panel refdetail">
          <div className="bigshot" onClick={() => openLb(refUrl(`cases/handraw/types/${sel.data.file}`), zoomList, `${sel.data.code} · ${sel.data.title}`)}>
            <img src={refUrl(`cases/handraw/types/${sel.data.file}`)} alt={sel.data.code} />
          </div>
          <div>
            <h2>
              <span className="chip">{sel.data.code}</span> {sel.data.title}
            </h2>
            <p className="hint" style={{ margin: "6px 0 0" }}>{sel.data.desc}</p>
            <div className="tagrow">
              <span className="chip">比例 {sel.data.aspect}</span>
              <span className="chip">规格 {sel.data.specId}</span>
              <span className="chip">动作 {sel.data.actionId}</span>
              {(sel.data.keywords || []).map((k) => (
                <span key={k} className="chip" style={{ background: "#f4efe7", color: "#7d6a58" }}>
                  {k}
                </span>
              ))}
            </div>
            <div className="hint">拿这个版式跑一遍编排：</div>
            <div className="cmd">{`node packages/gateway/src/cli.ts build "${sel.data.actionId} ${sel.data.specId} | 主题：${sel.data.title}" --domain image`}</div>
            <div className="row" style={{ marginTop: 10 }}>
              <button className="primary" onClick={() => remix("ref", sel.data.code)}>
                二次创作（换我的产品）
              </button>
              <Link className="navpill" href={`/library/${encodeURIComponent(sel.data.code)}`} prefetch={false}>
                独立页 ↗
              </Link>
              <button
                className="ghost"
                onClick={() => copy(`node packages/gateway/src/cli.ts build "${sel.data.actionId} ${sel.data.specId} | 主题：${sel.data.title}" --domain image`, "命令")}
              >
                复制命令
              </button>
              <a className="hint" href="https://github.com/yang0/handraw-style/blob/master/LAYOUTS.md" target="_blank" rel="noreferrer">
                上游图鉴
              </a>
              <button className="ghost" onClick={() => setSel(null)}>
                收起
              </button>
            </div>
            <div className="hint" style={{ marginTop: 8 }}>图型与预览图：handraw-style（yang0）· 按其许可保留署名</div>
          </div>
        </div>
      )}

      {sel?.kind === "tpl" && (
        <div className="panel refdetail">
          <div className="tplbody" style={{ borderLeft: "4px solid #4a3f35" }}>
            <span className="lbl">模板正文（可直接改主体后使用）</span>
            {sel.data.template}
          </div>
          <div>
            <h2>
              <span className="chip">{sel.data.code}</span> {sel.data.title}
            </h2>
            <p className="hint" style={{ margin: "6px 0 0" }}>{sel.data.desc}</p>
            <div className="tagrow">
              <span className="chip">比例 {sel.data.aspect}</span>
              <span className="chip">规格 {sel.data.specId}</span>
              <span className="chip">动作 {sel.data.actionId}</span>
              {(sel.data.keywords || []).map((k) => (
                <span key={k} className="chip" style={{ background: "#f4efe7", color: "#7d6a58" }}>
                  {k}
                </span>
              ))}
            </div>
            <div className="tplmeta">
              <div>
                <span className="lbl">构图</span>
                {sel.data.structure}
              </div>
              <div>
                <span className="lbl">光线</span>
                {sel.data.light}
              </div>
              <div>
                <span className="lbl">配色</span>
                {sel.data.palette}
              </div>
            </div>
            {(sel.data.thumbs || []).length > 0 && (
              <>
                <div className="hint">同类案例样张（点开看大图，来自上游合集，仅供选型参考）：</div>
                <div className="tplthumbs">
                  {(sel.data.thumbs || []).map((u) => (
                    <img
                      key={u}
                      src={u}
                      alt=""
                      loading="lazy"
                      onClick={() => openLb(u, (sel.data.thumbs || []).map((x) => ({ src: x, caption: `${sel.data.code} · 同类案例样张` })), `${sel.data.code} · 同类案例样张`)}
                    />
                  ))}
                </div>
              </>
            )}
            <div className="hint">拿这个模板跑一遍编排：</div>
            <div className="cmd">{`node packages/gateway/src/cli.ts build "${sel.data.actionId} ${sel.data.specId} | 主题：${sel.data.title}" --domain image`}</div>
            <div className="row" style={{ marginTop: 10 }}>
              <button className="primary" onClick={() => remix("tpl", sel.data.code)}>
                二次创作（换我的产品）
              </button>
              <Link className="navpill" href={`/library/${encodeURIComponent(sel.data.code)}`} prefetch={false}>
                独立页 ↗
              </Link>
              <button className="ghost" onClick={() => copy(sel.data.template, "模板")}>
                复制模板
              </button>
              <button
                className="ghost"
                onClick={() => copy(`node packages/gateway/src/cli.ts build "${sel.data.actionId} ${sel.data.specId} | 主题：${sel.data.title}" --domain image`, "命令")}
              >
                复制命令
              </button>
              <button className="ghost" onClick={() => setSel(null)}>
                收起
              </button>
            </div>
            <div className="hint" style={{ marginTop: 8 }}>
              改编自公开的 prompt 合集，品牌与工作室名已替换为风格描述；使用前请自行核对与调整。
            </div>
          </div>
        </div>
      )}

      {sel?.kind === "case" && (
        <div className="panel refdetail">
          <div className="bigshot" onClick={() => openLb(refUrl(sel.data.file), zoomList, `${sel.data.title || sel.data.id} · ${CASE_CAT_LABEL[sel.data.category] || sel.data.category}`)}>
            <img src={refUrl(sel.data.file)} alt="" />
          </div>
          <div>
            <h2>{sel.data.title || sel.data.id}</h2>
            <div className="tagrow">
              <span className="chip">{CASE_CAT_LABEL[sel.data.category] || sel.data.category}</span>
              <span className="chip">{(sources.find((s) => s.id === sel.data.source) || {}).name || sel.data.source}</span>
              {sel.data.author && <span className="chip">{sel.data.author}</span>}
              {sel.data.w && <span className="chip">{sel.data.w}×{sel.data.h}</span>}
            </div>
            <div className="tplbody" style={{ marginTop: 10 }}>
              {sel.data.prompt || "这个来源没有附提示词，图只作风格参考。"}
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <button className="primary" onClick={() => remix("case", sel.data.id)}>
                二次创作（换我的产品）
              </button>
              <Link className="navpill" href={`/library/${encodeURIComponent(sel.data.id)}`} prefetch={false}>
                独立页 ↗
              </Link>
              {sel.data.prompt && (
                <button className="ghost" onClick={() => copy(sel.data.prompt as string, "提示词")}>
                  复制提示词
                </button>
              )}
              {sel.data.sourceUrl && (
                <a className="navpill" href={sel.data.sourceUrl} target="_blank" rel="noreferrer">
                  打开来源仓库
                </a>
              )}
              <button className="ghost" onClick={() => setSel(null)}>
                收起
              </button>
            </div>
            <div className="hint" style={{ marginTop: 8 }}>
              许可：{(sources.find((s) => s.id === sel.data.source) || {}).licence || ""}　署名与原始作品请回来源仓库核对。
            </div>
          </div>
        </div>
      )}

      {pd && <PromptDialog data={pd} onClose={() => setPd(null)} />}

      {lb && (
        <Lightbox items={lb.items} index={lb.index} onIndex={(i) => setLb({ ...lb, index: i })} onClose={() => setLb(null)} />
      )}
      {toastView}
    </section>
  );
}
