"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";

type TplItem = {
  code: string;
  category: string;
  title?: string;
  desc?: string;
  template?: string;
  keywords?: string[];
  thumbs?: string[];
  image?: string;
  aspect?: string;
  specId?: string;
  actionId?: string;
  structure?: string;
  light?: string;
  palette?: string;
};

type TplDoc = {
  items: TplItem[];
  categories: Array<{ id: string; title: string; prefix?: string; note?: string; source?: string[]; count: number }>;
  total: number;
};

const CAT_LABEL: Record<string, string> = {
  photo: "照片",
  handdrawn: "手绘",
  magazine: "杂志海报",
  knowledge: "知识图解",
  figurine: "3D 手办",
  "case-derived": "案例模板",
  "case-samples": "样张转模板",
  comic: "漫画",
  illustration: "插画",
  product: "产品",
  expression: "表情动图",
};

export function TemplateDetail() {
  const params = useParams<{ code: string }>();
  const code = decodeURIComponent(params.code || "").toUpperCase();
  const [item, setItem] = useState<TplItem | null>(null);
  const [cat, setCat] = useState<{ title: string; note?: string; source?: string[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    (async () => {
      try {
        const d = await api<TplDoc>(`/templates?q=${encodeURIComponent(code)}&limit=5`);
        if (!alive) return;
        const found = d.items.find((x) => x.code.toUpperCase() === code);
        if (!found) {
          setError(`找不到模板 ${code}`);
          setLoading(false);
          return;
        }
        setItem(found);
        setCat(d.categories.find((c) => c.id === found.category) ?? null);
        setLoading(false);
      } catch (e) {
        if (!alive) return;
        setError((e as Error).message);
        setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [code]);

  const copy = useCallback(async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(""), 1600);
    } catch {
      setCopied("");
    }
  }, []);

  if (loading) return <section className="page">载入模板 {code}…</section>;
  if (error || !item)
    return (
      <section className="page">
        <div className="page-head">
          <h1>模板不存在</h1>
          <p className="desc">{error || `找不到 ${code}`}</p>
          <Link className="actbtn" href="/library">
            返回图库
          </Link>
        </div>
      </section>
    );

  const catTitle = CAT_LABEL[item.category] || cat?.title || item.category;
  const combo = [item.actionId, item.specId].filter(Boolean).join(" + ");
  const shareUrl = typeof window !== "undefined" ? window.location.href : "";

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <div className="brandline">
            <span className="chip">{item.code}</span>
            <span className="chip">{catTitle}</span>
            {item.aspect && <span className="chip">{item.aspect}</span>}
          </div>
          <h1>{item.title || item.code}</h1>
          <p className="desc">{item.desc || "可直接复用的提示词模板。"}</p>
        </div>
        <div className="spacer" />
        <Link className="actbtn" href="/library">← 图库</Link>
        <Link className="actbtn primary" href={`/create?tpl=${encodeURIComponent(item.code)}`}>
          用这个模板创作 →
        </Link>
      </div>

      <div className="cols">
        <div className="stack">
          <div className="panel">
            <h3>提示词正文</h3>
            <div className="tplbody">{item.template || "（本条没有正文）"}</div>
            <div className="row" style={{ marginTop: 12 }}>
              <button className="actbtn primary" onClick={() => void copy(item.template || "", "正文")}>
                {copied === "正文" ? "已复制 ✓" : "复制正文"}
              </button>
              {combo && (
                <button className="actbtn" onClick={() => void copy(`${combo} | ${item.template || ""}`, "组合")}>
                  {copied === "组合" ? "已复制 ✓" : "复制带编号组合"}
                </button>
              )}
              <button className="actbtn" onClick={() => void copy(shareUrl, "链接")}>
                {copied === "链接" ? "已复制 ✓" : "复制页面链接"}
              </button>
            </div>
            <p className="hint" style={{ marginTop: 10 }}>
              带编号组合可直接贴给 WorkBuddy / Codex 的 mediaforge skill 走校验入口。
            </p>
          </div>

          {(item.structure || item.light || item.palette) && (
            <div className="panel">
              <h3>构图 · 光线 · 配色</h3>
              <div className="tplmeta">
                <div><b>构图</b><p>{item.structure || "—"}</p></div>
                <div><b>光线</b><p>{item.light || "—"}</p></div>
                <div><b>配色</b><p>{item.palette || "—"}</p></div>
              </div>
            </div>
          )}

          {item.keywords && item.keywords.length > 0 && (
            <div className="panel">
              <h3>关键词</h3>
              <div className="tagrow">
                {item.keywords.map((k) => (
                  <Link key={k} className="chipbtn" href={`/library?q=${encodeURIComponent(k)}`}>
                    <span className="c">{k}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="stack">
          <div className="panel">
            <h3>编排参数</h3>
            <div className="kv">
              <b>模板编号</b><span>{item.code}</span>
              <b>分类</b><span>{catTitle}</span>
              <b>动作</b><span>{item.actionId || "—"}</span>
              <b>规格</b><span>{item.specId || "—"}</span>
              <b>画幅</b><span>{item.aspect || "—"}</span>
            </div>
            {combo && <div className="cmd">{combo}</div>}
          </div>

          {cat?.source && cat.source.length > 0 && (
            <div className="panel">
              <h3>来源与许可</h3>
              <p className="hint">{cat.note}</p>
              <p className="hint">来源：{cat.source.join("、")}</p>
              <p className="hint">模板经改编，品牌与工作室名已替换为风格描述；使用前请自行核对与调整，保留原作者署名。</p>
            </div>
          )}

          {item.thumbs && item.thumbs.length > 0 && (
            <div className="panel">
              <h3>同类样张（{item.thumbs.length}）</h3>
              <div className="tplthumbs">
                {item.thumbs.slice(0, 12).map((u) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={u} src={u} alt="同类样张" loading="lazy" />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
