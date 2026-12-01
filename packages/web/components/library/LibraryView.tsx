"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api, refUrl } from "@/lib/api";
import type {
  CaseItem,
  CasesDoc,
  LightboxItem,
  RefType,
  RefsDoc,
  TplCategory,
  TplItem,
  TplsDoc,
} from "@/lib/types";
import { Lightbox } from "@/components/Lightbox";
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

type LibItem = {
  kind: "ref" | "tpl" | "case";
  code: string;
  cat: string;
  catKey: string;
  catTitle: string;
  title: string;
  img: string;
  aspect: string;
  hay: string;
  ref?: RefType;
  tpl?: TplItem;
  kase?: CaseItem;
};

type Selection =
  | { kind: "ref"; data: RefType }
  | { kind: "tpl"; data: TplItem }
  | { kind: "case"; data: CaseItem }
  | null;

export function LibraryView() {
  const { toast, toastView } = useToast();
  const [refs, setRefs] = useState<RefsDoc | null>(null);
  const [tpls, setTpls] = useState<TplsDoc | null>(null);
  const [cases, setCases] = useState<CasesDoc | null>(null);
  const [kind, setKind] = useState("all");
  const [cat, setCat] = useState("all");
  const [query, setQuery] = useState("");
  const [zoom, setZoom] = useState(1);
  const [limit, setLimit] = useState(240);
  const [sel, setSel] = useState<Selection>(null);
  const [lb, setLb] = useState<{ items: LightboxItem[]; index: number } | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [r, t, c] = await Promise.all([
          api<RefsDoc>("/references"),
          api<TplsDoc>("/templates"),
          api<CasesDoc>("/cases"),
        ]);
        if (!alive) return;
        setRefs(r);
        setTpls(t);
        setCases(c);
      } catch (e) {
        toast(`图库加载失败：${(e as Error).message}`, true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [toast]);

  const items = useMemo<LibItem[]>(() => {
    const out: LibItem[] = [];
    if (refs) {
      for (const t of refs.types) {
        out.push({
          kind: "ref",
          code: t.code,
          cat: t.category,
          catKey: `ref:${t.category}`,
          catTitle: REF_CAT_LABEL[t.category] || t.category,
          title: t.title,
          img: refUrl(`cases/handraw/types/${t.file}`),
          aspect: t.aspect,
          ref: t,
          hay: `${t.code} ${t.title} ${t.desc || ""} ${(t.keywords || []).join(" ")}`.toLowerCase(),
        });
      }
    }
    if (tpls) {
      for (const t of tpls.items) {
        out.push({
          kind: "tpl",
          code: t.code,
          cat: t.category,
          catKey: t.category,
          catTitle: (tpls.categories.find((c) => c.id === t.category) || ({} as TplCategory)).title || t.category,
          title: t.title,
          img: (t.thumbs && t.thumbs[0]) || "",
          aspect: t.aspect,
          tpl: t,
          hay: `${t.code} ${t.title} ${t.desc || ""} ${(t.keywords || []).join(" ")} ${t.template || ""}`.toLowerCase(),
        });
      }
    }
    if (cases) {
      for (const c of cases.items) {
        out.push({
          kind: "case",
          code: c.id,
          cat: c.category,
          catKey: c.category,
          catTitle: CASE_CAT_LABEL[c.category] || c.category,
          title: c.title || c.id,
          img: refUrl(c.file),
          aspect: "",
          kase: c,
          hay: `${c.id} ${c.title || ""} ${c.prompt || ""} ${c.source}`.toLowerCase(),
        });
      }
    }
    return out;
  }, [refs, tpls, cases]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((x) => {
      if (kind !== "all" && x.kind !== kind) return false;
      if (cat !== "all" && x.catKey !== cat) return false;
      if (q && !x.hay.includes(q)) return false;
      return true;
    });
  }, [items, kind, cat, query]);

  const slice = filtered.slice(0, limit);
  const kindCount = useMemo(() => {
    const c: Record<string, number> = { all: items.length };
    for (const x of items) c[x.kind] = (c[x.kind] || 0) + 1;
    return c;
  }, [items]);

  const catDefs = useMemo(() => {
    const pool = kind === "all" ? items : items.filter((x) => x.kind === kind);
    const counts: Record<string, number> = { all: pool.length };
    for (const x of pool) counts[x.catKey] = (counts[x.catKey] || 0) + 1;
    const defs: [string, string][] = [["all", "全部"]];
    const showRef = kind === "all" || kind === "ref";
    const showTpl = kind === "all" || kind === "tpl" || kind === "case";
    if (showRef) for (const k of Object.keys(REF_CAT_LABEL)) if (counts[`ref:${k}`]) defs.push([`ref:${k}`, REF_CAT_LABEL[k]]);
    if (showTpl) for (const k of Object.keys(CASE_CAT_LABEL)) if (counts[k]) defs.push([k, CASE_CAT_LABEL[k]]);
    return { defs, counts };
  }, [items, kind]);

  const zoomList = useMemo<LightboxItem[]>(
    () =>
      slice
        .filter((x) => x.img)
        .map((x) => ({ src: x.img, caption: `${LIB_KIND_SHORT[x.kind]} · ${x.code} · ${x.title}` })),
    [slice],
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

  const refList: LightboxItem[] = (refs?.types || []).map((t) => ({
    src: refUrl(`cases/handraw/types/${t.file}`),
    caption: `${t.code} · ${t.title}`,
  }));

  const caseList: LightboxItem[] = (cases?.items || [])
    .filter((c) => c.file)
    .map((c) => ({ src: refUrl(c.file), caption: `${c.title || c.id} · ${CASE_CAT_LABEL[c.category] || c.category}` }));

  const desc = query.trim()
    ? `筛出 ${filtered.length} / ${items.length} 条（版式 ${kindCount.ref || 0} · 模板 ${kindCount.tpl || 0} · 样张 ${kindCount.case || 0}），点缩略图放大，点标题看详情。`
    : `版式参考 ${kindCount.ref || 0} 张（看结构）· 提示词模板 ${kindCount.tpl || 0} 条（看写法）· 案例样张 ${kindCount.case || 0} 张（看真实成品），混在一个网格里筛，点缩略图可放大。`;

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
            setLimit(240);
          }}
        />
        <button
          className="ghost"
          onClick={() => {
            setQuery("");
            setKind("all");
            setCat("all");
            setLimit(240);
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
              setLimit(240);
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
              setLimit(240);
            }}
          >
            {label}
            <span className="c">{catDefs.counts[k] || 0}</span>
          </button>
        ))}
      </div>

      <div className={`grid refgrid${zoom === 2 ? " big" : ""}`} style={{ marginTop: 4 }}>
        {!slice.length && <div className="empty">没有匹配的条目。</div>}
        {slice.map((x) => {
          const on =
            (sel?.kind === "ref" && sel.data.code === x.code && x.kind === "ref") ||
            (sel?.kind === "tpl" && sel.data.code === x.code && x.kind === "tpl") ||
            (sel?.kind === "case" && sel.data.id === x.code && x.kind === "case");
          return (
            <div
              key={`${x.kind}-${x.code}`}
              className={`tile${on ? " on" : ""}`}
              onClick={() => {
                if (x.kind === "ref" && x.ref) setSel({ kind: "ref", data: x.ref });
                else if (x.kind === "tpl" && x.tpl) setSel({ kind: "tpl", data: x.tpl });
                else if (x.kind === "case" && x.kase) setSel({ kind: "case", data: x.kase });
              }}
            >
              <div
                className={`shot${x.img ? " hasimg" : ""}`}
                onClick={(ev) => {
                  if (!x.img) return;
                  ev.stopPropagation();
                  openLb(x.img, zoomList, `${LIB_KIND_SHORT[x.kind]} · ${x.code} · ${x.title}`);
                }}
              >
                {x.img && <img src={x.img} alt="" loading="lazy" />}
                {x.img && (
                  <button
                    className="zoombtn"
                    title="放大查看"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      openLb(x.img, zoomList, `${LIB_KIND_SHORT[x.kind]} · ${x.code} · ${x.title}`);
                    }}
                  >
                    ⤢
                  </button>
                )}
              </div>
              <div className="cap">
                <span className={`code libkind-${x.kind}`}>{LIB_KIND_SHORT[x.kind]}</span>
                <span className="name" title={x.title}>
                  {x.title}
                </span>
                <span className="sz">{x.code}</span>
              </div>
            </div>
          );
        })}
      </div>

      {filtered.length > slice.length && (
        <div className="row" style={{ marginTop: 14 }}>
          <button className="ghost" onClick={() => setLimit((n) => n + 240)}>
            加载更多（已显示 {slice.length} / {filtered.length}）
          </button>
        </div>
      )}

      {sel?.kind === "ref" && (
        <div className="panel refdetail">
          <div className="bigshot" onClick={() => openLb(refUrl(`cases/handraw/types/${sel.data.file}`), refList, `${sel.data.code} · ${sel.data.title}`)}>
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
              <button
                className="primary"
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
              <button className="primary" onClick={() => copy(sel.data.template, "模板")}>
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
          <div className="bigshot" onClick={() => openLb(refUrl(sel.data.file), caseList, `${sel.data.title || sel.data.id} · ${CASE_CAT_LABEL[sel.data.category] || sel.data.category}`)}>
            <img src={refUrl(sel.data.file)} alt="" />
          </div>
          <div>
            <h2>{sel.data.title || sel.data.id}</h2>
            <div className="tagrow">
              <span className="chip">{CASE_CAT_LABEL[sel.data.category] || sel.data.category}</span>
              <span className="chip">{(cases?.sources.find((s) => s.id === sel.data.source) || {}).name || sel.data.source}</span>
              {sel.data.author && <span className="chip">{sel.data.author}</span>}
              {sel.data.w && <span className="chip">{sel.data.w}×{sel.data.h}</span>}
            </div>
            <div className="tplbody" style={{ marginTop: 10 }}>
              {sel.data.prompt || "这个来源没有附提示词，图只作风格参考。"}
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              {sel.data.prompt && (
                <button className="primary" onClick={() => copy(sel.data.prompt as string, "提示词")}>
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
              许可：{(cases?.sources.find((s) => s.id === sel.data.source) || {}).licence || ""}　署名与原始作品请回来源仓库核对。
            </div>
          </div>
        </div>
      )}

      {lb && (
        <Lightbox items={lb.items} index={lb.index} onIndex={(i) => setLb({ ...lb, index: i })} onClose={() => setLb(null)} />
      )}
      {toastView}
    </section>
  );
}
