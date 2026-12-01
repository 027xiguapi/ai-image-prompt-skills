"use client";

import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { api, assetUrl, refUrl } from "@/lib/api";
import type { GalleryDoc, GalleryEntry, TplItem, TplsDoc } from "@/lib/types";
import { Lightbox } from "@/components/Lightbox";
import { useToast } from "@/components/Toast";

type Spec = { id: string; name?: string; zh?: string; width?: number; height?: number; ratio?: string };
type Style = { id: string; name?: string; zh?: string; family?: string };
type Catalog = { actions?: unknown[]; styles?: Style[]; specs?: Spec[] };
type Provider = { id: string; label?: string; media?: string[]; targets?: string[]; domains?: string[]; remote?: boolean; requiresCredential?: boolean };

type GenResult = {
  ok?: boolean;
  stage?: string;
  galleryId?: string;
  executorId?: string;
  payload?: { meta?: { actionId?: string; styleIds?: string[]; specId?: string } };
  errors?: { level?: string; code?: string; message: string }[];
  warnings?: { level?: string; message: string }[];
  error?: { code?: string; message?: string };
};

const TOKEN_RE = /\{([^{}]+)\}/g;

export function CreateView() {
  const router = useRouter();
  const params = useSearchParams();
  const { toast, toastView } = useToast();
  const tplCode = params.get("tpl");

  const [list, setList] = useState<TplItem[]>([]);
  const [selected, setSelected] = useState<TplItem | null>(null);
  const [ready, setReady] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [pick, setPick] = useState("");
  const [code, setCode] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [prompt, setPrompt] = useState("");
  const [specId, setSpecId] = useState("");
  const [styleId, setStyleId] = useState("");
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<GenResult | null>(null);
  const [history, setHistory] = useState<GalleryEntry[]>([]);
  const [lb, setLb] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [l, c, p] = await Promise.all([
          api<TplsDoc>("/templates?limit=60"),
          api<Catalog>("/catalog?domain=image"),
          api<{ providers: Provider[] }>("/capabilities"),
        ]);
        if (!alive) return;
        setList(l.items);
        setCatalog(c);
        setProviders(p.providers || []);
        // 地址栏里的模板可能不在首页 60 条里，按编号精确查一次
        let first: TplItem | undefined = tplCode
          ? (await api<TplsDoc>(`/templates?q=${encodeURIComponent(tplCode)}&limit=5`)).items.find((x) => x.code === tplCode)
          : undefined;
        if (!first) first = l.items[0];
        if (first) selectTemplate(first);
        setReady(true);
      } catch (e) {
        if (alive) toast(`创作台加载失败：${(e as Error).message}`, true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [tplCode, toast]);

  // 模板选择器：服务端搜索，只在输入变化时拉 60 条
  useEffect(() => {
    if (!ready) return;
    const q = pick.trim();
    const timer = setTimeout(async () => {
      setLoadingList(true);
      try {
        const d = await api<TplsDoc>(`/templates?limit=60${q ? `&q=${encodeURIComponent(q)}` : ""}`);
        setList(d.items);
      } catch (e) {
        toast(`模板搜索失败：${(e as Error).message}`, true);
      } finally {
        setLoadingList(false);
      }
    }, q ? 300 : 0);
    return () => clearTimeout(timer);
  }, [pick, ready, toast]);

  const refreshHistory = useMemo(
    () => async () => {
      try {
        const g = await api<GalleryDoc>("/gallery?limit=16&media=image");
        setHistory((g.entries || []).filter((e) => String(e.mime || "").startsWith("image/")));
      } catch {
        /* 历史只做展示，失败不打扰 */
      }
    },
    [],
  );

  useEffect(() => {
    void refreshHistory();
  }, [refreshHistory]);

  const tokens = useMemo(() => {
    if (!selected) return [];
    return [...new Set(Array.from(selected.template.matchAll(TOKEN_RE)).map((m) => m[1]))];
  }, [selected]);

  const filled = useMemo(() => {
    if (!selected) return "";
    return selected.template.replace(TOKEN_RE, (_, name: string) => values[name]?.trim() || `{${name}}`);
  }, [selected, values]);

  function selectTemplate(t: TplItem) {
    setSelected(t);
    setCode(t.code);
    setValues({});
    setSpecId(t.specId || "");
    setPrompt(t.template);
    setResult(null);
    router.replace(`/create?tpl=${encodeURIComponent(t.code)}`, { scroll: false });
  }

  const targets = useMemo(() => {
    const set = new Set<string>();
    for (const p of providers) {
      if (p.media && p.media.length && !p.media.includes("image")) continue;
      for (const t of p.targets || []) set.add(t);
    }
    return [...set];
  }, [providers]);

  async function generate() {
    if (!selected) return;
    setBusy(true);
    try {
      const body: Record<string, unknown> = {
        domain: "image",
        actionId: selected.actionId,
        specId,
        customPrompt: prompt.trim() || filled,
      };
      if (styleId) body.styleIds = [styleId];
      if (target) body.target = target;
      const res = await api<GenResult>("/generate", { method: "POST", body: JSON.stringify(body) });
      setResult(res);
      if (res.ok) {
        toast(res.galleryId ? `已生成并入库 ${res.galleryId}` : "已生成");
        void refreshHistory();
      } else {
        const msg = res.error?.message || res.errors?.[0]?.message || "生成失败";
        toast(msg, true);
      }
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  const specs = catalog?.specs || [];
  const styles = catalog?.styles || [];
  const need = tokens.filter((t) => !values[t]?.trim());

  return (
    <section className="page create">
      <div className="page-head">
        <div>
          <div className="crumb">
            <Link href="/" className="hint">
              ← 返回发现
            </Link>
          </div>
          <h1>创作台</h1>
          <p className="desc">选一套模板，填上你的主体，生成同款画面；生成结果会自动进图库，可继续精修或用作画布素材。</p>
        </div>
        <span className="spacer" />
        {selected && (
          <span className="chip">
            {selected.code} · {selected.aspect} · {selected.actionId}
          </span>
        )}
      </div>

      <div className="create-cols">
        <div className="stack">
          <div className="panel">
            <h3>1 · 选模板</h3>
            <div className="libsearch" style={{ margin: "0 0 10px" }}>
              <input value={pick} onChange={(e) => setPick(e.target.value)} placeholder="搜模板：海报、手绘、知识图…" />
            </div>
            <div className="tplpick">
              {list.map((t) => (
                <button
                  key={t.code}
                  className={`tplitem${t.code === code ? " on" : ""}`}
                  onClick={() => selectTemplate(t)}
                >
                  {(() => {
                    const cover = (t.thumbs && t.thumbs[0]) || (t.image ? refUrl(t.image) : "");
                    return cover ? <img src={cover} alt="" loading="lazy" /> : <span className="fph">无图</span>;
                  })()}
                  <span className="tplitem-t">
                    <b>{t.code}</b>
                    {t.title}
                  </span>
                </button>
              ))}
              {loadingList && <div className="hint">搜索中…</div>}
              {!loadingList && !list.length && <div className="hint">没有匹配的模板。</div>}
            </div>
          </div>

          {selected && (
            <div className="panel">
              <h3>2 · 模板结构</h3>
              <div className="tplmeta">
                <div>
                  <span className="lbl">构图</span>
                  {selected.structure}
                </div>
                <div>
                  <span className="lbl">光线</span>
                  {selected.light}
                </div>
                <div>
                  <span className="lbl">配色</span>
                  {selected.palette}
                </div>
              </div>
              {(selected.thumbs?.length ?? 0) > 0 ? (
                <div className="tplthumbs">
                  {selected.thumbs!.map((u) => (
                    <img key={u} src={u} alt="" loading="lazy" onClick={() => setLb(u)} />
                  ))}
                </div>
              ) : selected.image ? (
                <div className="tplthumbs">
                  <img src={refUrl(selected.image)} alt="" loading="lazy" onClick={() => setLb(refUrl(selected.image!))} />
                </div>
              ) : null}
            </div>
          )}
        </div>

        <div className="stack">
          {selected && (
            <div className="panel">
              <h3>3 · 填主体 / 改描述</h3>
              {tokens.length > 0 && (
                <div className="tokens">
                  {tokens.map((t) => (
                    <label key={t} className="token">
                      <span className="lbl">
                        {t}
                        {!values[t]?.trim() && <i className="need">待填</i>}
                      </span>
                      <input value={values[t] || ""} onChange={(e) => setValues((v) => ({ ...v, [t]: e.target.value }))} placeholder={`写上${t}`} />
                    </label>
                  ))}
                </div>
              )}
              <label className="f" style={{ maxWidth: "none", marginTop: 10 }}>
                最终提示词（可继续改）
                <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={6} />
              </label>
              <div className="row" style={{ marginTop: 8 }}>
                <label className="f">
                  画幅
                  <select value={specId} onChange={(e) => setSpecId(e.target.value)}>
                    {specs.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.id} {s.name} {s.width && s.height ? `${s.width}×${s.height}` : s.ratio}
                      </option>
                    ))}
                    {!specs.length && <option value={specId}>{specId}</option>}
                  </select>
                </label>
                <label className="f">
                  风格
                  <select value={styleId} onChange={(e) => setStyleId(e.target.value)}>
                    <option value="">按模板 / 不额外指定</option>
                    {styles.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.id} {s.zh || s.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="f">
                  执行器
                  <select value={target} onChange={(e) => setTarget(e.target.value)}>
                    <option value="">自动路由</option>
                    {targets.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="row" style={{ marginTop: 12, alignItems: "center" }}>
                <button className="primary big" onClick={() => void generate()} disabled={busy}>
                  {busy ? "生成中…" : "生成图片"}
                </button>
                <button
                  className="ghost"
                  onClick={() => {
                    void navigator.clipboard?.writeText(prompt.trim() || filled);
                    toast("提示词已复制");
                  }}
                >
                  复制提示词
                </button>
                <span className="hint">{need.length ? `还有 ${need.length} 个主体位没填：${need.join(" / ")}` : "主体位已填满，可直接生成"}</span>
              </div>
            </div>
          )}

          <div className="panel">
            <h3>4 · 结果</h3>
            {result?.ok && result.galleryId ? (
              <>
                <div className="genout">
                  <img src={assetUrl(String(result.galleryId))} alt="生成结果" onClick={() => setLb(assetUrl(String(result.galleryId)))} />
                </div>
                <div className="row" style={{ marginTop: 10 }}>
                  <span className="hint">
                    {result.executorId || "executor"} · {result.galleryId}
                  </span>
                  <span className="spacer" />
                  <Link className="navpill" href={`/tools?id=${encodeURIComponent(result.galleryId)}`}>
                    去工具台精修
                  </Link>
                  <Link className="navpill" href={`/canvas?asset=${encodeURIComponent(result.galleryId)}`}>
                    放进画布
                  </Link>
                </div>
              </>
            ) : result ? (
              <div className="errbox">
                <b>没生成成功</b>
                <p>{result.error?.message || result.errors?.map((e) => e.message).join("；") || "执行器未返回结果"}</p>
                <p className="hint">检查 mediaforge.config.json 里的执行器配置（未接模型时会落到 mock）。</p>
              </div>
            ) : (
              <div className="genplaceholder">
                <span>生成结果会出现在这里</span>
                <span className="hint">当前未接真实模型时，mock 执行器会返回一张示意卡，用来跑通整条链路。</span>
              </div>
            )}
            {!!result?.warnings?.length && (
              <div className="hint" style={{ marginTop: 8 }}>
                {result.warnings.map((w, i) => (
                  <div key={i}>· {w.message}</div>
                ))}
              </div>
            )}
          </div>

          {!!history.length && (
            <div className="panel">
              <h3>最近生成</h3>
              <div className="histstrip">
                {history.map((e) => (
                  <button key={e.id} className="histitem" onClick={() => setLb(assetUrl(e.id))} title={e.id}>
                    <img src={assetUrl(e.id)} alt={e.id} loading="lazy" />
                    <span>{e.note || e.actionId || e.createdAt?.slice(0, 10)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {lb && <Lightbox items={[{ src: lb, caption: "生成结果" }]} index={0} onIndex={() => {}} onClose={() => setLb(null)} />}
      {toastView}
    </section>
  );
}
