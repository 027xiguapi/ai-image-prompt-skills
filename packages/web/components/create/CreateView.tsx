"use client";

import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, assetUrl, refUrl } from "@/lib/api";
import type { CasesDoc, GalleryDoc, GalleryEntry, RefType, TplItem, TplsDoc } from "@/lib/types";
import { Lightbox } from "@/components/Lightbox";
import { Fold } from "@/components/Fold";
import { useToast } from "@/components/Toast";

type Spec = { id: string; name?: string; zh?: string; width?: number; height?: number; ratio?: string };
type Style = { id: string; name?: string; zh?: string; family?: string };
type Catalog = { actions?: unknown[]; styles?: Style[]; specs?: Spec[] };
type Provider = { id: string; label?: string; media?: string[]; targets?: string[]; domains?: string[]; remote?: boolean; requiresCredential?: boolean };
type ColorItem = { id: string; zh: string; name?: string; family?: string; hex: string };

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

type AgentStyle = { id: string; name?: string; zh?: string; en?: string };
type AgentColor = { id: string; zh?: string; name?: string; en?: string; promptZh?: string; promptEn?: string };
type AgentResult = {
  ok?: boolean;
  brief?: string;
  mode?: string;
  catTitle?: string;
  template?: TplItem;
  style?: AgentStyle;
  colors?: AgentColor[];
  reasons?: string[];
  promptZh?: string;
  promptEn?: string;
  error?: string;
};

type RemixKind = "ref" | "tpl" | "case" | "asset";
type RemixSource = {
  kind: RemixKind;
  code: string;
  title: string;
  img: string;
  /** 选中案例图在 references/ 下的相对路径，作为二次创作的视觉参考 */
  sourceFile?: string;
  /** 首页「最新」里的已有作品作为参考图时，用画廊 id 从服务端取原图 */
  sourceAssetId?: string;
  prompt: string;
  actionId: string;
  specId: string;
  aspect: string;
};
type RemixResult = {
  ok?: boolean;
  mode?: "model" | "local";
  executorId?: string;
  galleryId?: string;
  prompt?: string;
  error?: string;
};

const AGENT_MODES: [string, string, string][] = [
  ["pure", "纯图", "画面不出现文字，适合插画配图"],
  ["text", "图文", "文字进画面，适合金句/社媒图"],
  ["poster", "海报", "先造隐喻再出图，主标题明显"],
];

const AGENT_SAMPLES = [
  "猫咪在窗台晒太阳的治愈插画，秋天午后",
  "二十四节气·秋分的国风海报",
  "新手手冲咖啡步骤信息图",
  "复古港风奶茶产品海报",
  "像素风独立游戏封面，夜景霓虹",
];

const KIND_LABEL: Record<RemixKind, string> = { ref: "版式", tpl: "模板", case: "样张", asset: "我的作品" };
const DEFAULT_COLORS = ["C-26", "C-34"];

const TOKEN_RE = /\{([^{}]+)\}/g;

export function CreateView({ initialPrompt = "" }: { initialPrompt?: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const { toast, toastView } = useToast();
  const tplCode = params.get("tpl");
  const remixParam = params.get("remix");

  const [list, setList] = useState<TplItem[]>([]);
  const [selected, setSelected] = useState<TplItem | null>(null);
  const [ready, setReady] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [pick, setPick] = useState("");
  const [code, setCode] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [prompt, setPrompt] = useState(initialPrompt);
  const [specId, setSpecId] = useState("");
  const [styleId, setStyleId] = useState("");
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<GenResult | null>(null);
  const [history, setHistory] = useState<GalleryEntry[]>([]);
  const [lb, setLb] = useState<string | null>(null);
  const [brief, setBrief] = useState(initialPrompt);
  const [agentMode, setAgentMode] = useState("pure");
  const [agentBusy, setAgentBusy] = useState(false);
  const [agent, setAgent] = useState<AgentResult | null>(null);
  const [agentLang, setAgentLang] = useState<"zh" | "en">("zh");

  // 二次创作：从图库带过来的那张图 + 用户自己的产品图
  const [remix, setRemix] = useState<RemixSource | null>(null);
  const [remixError, setRemixError] = useState("");
  const [product, setProduct] = useState<{ id: string; name: string; url: string } | null>(null);
  const [productBusy, setProductBusy] = useState(false);
  const [remixTitle, setRemixTitle] = useState("");
  const [remixSubtitle, setRemixSubtitle] = useState("");
  const [remixPoints, setRemixPoints] = useState("");
  const [remixSpec, setRemixSpec] = useState("");
  const [remixStyle, setRemixStyle] = useState("");
  const [remixColors, setRemixColors] = useState<string[]>(DEFAULT_COLORS);
  const [remixPrompt, setRemixPrompt] = useState("");
  const [remixBusy, setRemixBusy] = useState(false);
  const [remixResult, setRemixResult] = useState<RemixResult | null>(null);
  const [colors, setColors] = useState<ColorItem[]>([]);
  const productFileRef = useRef<HTMLInputElement>(null);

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
        if (first) selectTemplate(first, { keepPrompt: Boolean(initialPrompt) });
        setReady(true);
      } catch (e) {
        if (alive) toast(`创作台加载失败：${(e as Error).message}`, true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [tplCode, toast]);

  // 主题色：二次创作要选主色 / 点缀色，颜色名带 hex 才能显示色块
  useEffect(() => {
    let alive = true;
    api<{ colors: ColorItem[] }>("/colors")
      .then((d) => {
        if (alive) setColors(d.colors || []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // 图库带过来的 remix 参数：ref:EC-005 / tpl:HD-001 / case:xxx
  useEffect(() => {
    const raw = remixParam;
    if (!raw) {
      setRemix(null);
      setRemixError("");
      return;
    }
    const [kind, ...rest] = raw.split(":");
    const itemCode = rest.join(":");
    if (!kind || !itemCode) {
      setRemix(null);
      return;
    }
    let alive = true;
    setRemixError("");
    (async () => {
      try {
        if (kind === "ref") {
          const d = await api<{ items: { code: string; title: string; img: string; ref?: RefType }[] }>(
            `/library?kind=ref&q=${encodeURIComponent(itemCode)}&limit=20`,
          );
          const hit = d.items.find((x) => x.code === itemCode);
          if (!hit?.ref) throw new Error(`图库里找不到版式 ${itemCode}`);
          if (!alive) return;
          setRemix({
            kind: "ref",
            code: itemCode,
            title: hit.ref.title,
            img: hit.img,
            prompt: hit.ref.prompt || hit.ref.desc,
            actionId: hit.ref.actionId,
            specId: hit.ref.specId,
            aspect: hit.ref.aspect,
          });
        } else if (kind === "tpl") {
          const d = await api<TplsDoc>(`/templates?q=${encodeURIComponent(itemCode)}&limit=10`);
          const hit = d.items.find((x) => x.code === itemCode);
          if (!hit) throw new Error(`模板库找不到 ${itemCode}`);
          if (!alive) return;
          setRemix({
            kind: "tpl",
            code: itemCode,
            title: hit.title,
            img: (hit.thumbs && hit.thumbs[0]) || (hit.image ? refUrl(hit.image) : ""),
            prompt: hit.template,
            actionId: hit.actionId,
            specId: hit.specId,
            aspect: hit.aspect,
          });
        } else if (kind === "case") {
          const d = await api<CasesDoc>(`/cases?q=${encodeURIComponent(itemCode)}&limit=10`);
          const hit = d.items.find((x) => x.id === itemCode);
          if (!hit) throw new Error(`案例库找不到 ${itemCode}`);
          if (!alive) return;
          setRemix({
            kind: "case",
            code: itemCode,
            title: hit.title || hit.id,
            img: refUrl(hit.file),
            sourceFile: hit.file,
            prompt: hit.prompt || "",
            actionId: "A-002",
            specId: "SP-01",
            aspect: hit.w && hit.h ? `${hit.w}:${hit.h}` : "",
          });
        } else if (kind === "asset") {
          // 首页「最新」里的已有作品：从画廊读回条目，把这张图当视觉参考
          const d = await api<{ entry: GalleryEntry }>(`/gallery?id=${encodeURIComponent(itemCode)}`);
          if (!d.entry) throw new Error(`作品不存在：${itemCode}`);
          if (!alive) return;
          const e = d.entry;
          setRemix({
            kind: "asset",
            code: itemCode,
            title: e.note || e.actionId || "我的作品",
            img: assetUrl(itemCode),
            sourceAssetId: itemCode,
            prompt: "",
            actionId: e.actionId || "A-002",
            specId: "SP-01",
            aspect: e.width && e.height ? `${e.width}:${e.height}` : "",
          });
        } else {
          throw new Error(`不认识的二次创作来源：${kind}`);
        }
      } catch (e) {
        if (alive) setRemixError((e as Error).message);
      }
    })();
    return () => {
      alive = false;
    };
  }, [remixParam]);

  // 换源时重置表单
  useEffect(() => {
    setRemixResult(null);
    setRemixTitle("");
    setRemixSubtitle("");
    setRemixPoints("");
    setRemixStyle("");
    setRemixColors(DEFAULT_COLORS);
    setRemixSpec(remix?.specId || "SP-01");
    setRemixPrompt(remix?.prompt || "");
  }, [remix?.code, remix?.specId, remix?.prompt]);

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

  function selectTemplate(t: TplItem, opts?: { keepPrompt?: boolean }) {
    setSelected(t);
    setCode(t.code);
    setValues({});
    setSpecId(t.specId || "");
    // 首页带过来的主题词不能被模板默认文案覆盖，只有用户主动换模板时才重置
    if (!opts?.keepPrompt) setPrompt(t.template);
    setResult(null);
    if (!remixParam) {
      const next = new URLSearchParams({ tpl: t.code });
      if (opts?.keepPrompt && initialPrompt) next.set("prompt", initialPrompt);
      router.replace(`/create?${next.toString()}`, { scroll: false });
    }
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

  async function recommend() {
    const text = brief.trim();
    if (!text) {
      toast("先用一句话写清想画什么", true);
      return;
    }
    setAgentBusy(true);
    try {
      const res = await api<AgentResult>("/agent/recommend", {
        method: "POST",
        body: JSON.stringify({ brief: text, mode: agentMode }),
      });
      if (!res.ok) {
        toast(res.error || "智能体没给出方案", true);
        return;
      }
      setAgent(res);
      setAgentLang("zh");
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setAgentBusy(false);
    }
  }

  function applyAgent() {
    if (!agent?.template) return;
    selectTemplate(agent.template);
    if (agent.style?.id) setStyleId(agent.style.id);
    if (agent.promptZh) setPrompt(agent.promptZh);
    toast("已套用智能体方案，可直接生成或继续改");
  }

  async function uploadProduct(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast("请选一张图片（png / jpg / webp）", true);
      return;
    }
    setProductBusy(true);
    try {
      const b64 = await new Promise<string>((resolve) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result).split(",")[1] || "");
        fr.readAsDataURL(file);
      });
      const res = await api<{ entry: GalleryEntry }>("/gallery", {
        method: "POST",
        body: JSON.stringify({ b64, mime: file.type, tags: ["product"], note: file.name }),
      });
      setProduct({ id: res.entry.id, name: file.name, url: assetUrl(res.entry.id) });
      toast(`产品图已入库 ${res.entry.id}`);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setProductBusy(false);
    }
  }

  async function generateRemix() {
    if (!remix) return;
    if (!product) {
      toast("先上传一张产品图", true);
      return;
    }
    setRemixBusy(true);
    try {
      const res = await api<RemixResult>("/remix", {
        method: "POST",
        body: JSON.stringify({
          remixKind: remix.kind,
          refCode: remix.kind === "ref" ? remix.code : "",
          // 选中案例图：服务端据此读取原图做视觉参考（本机合成时会铺成底图）
          sourceFile: remix.sourceFile || "",
          // 首页「最新」已有作品作为参考图时的画廊 id
          sourceAssetId: remix.sourceAssetId || "",
          // 源图自带的提示词：case 没有 layout，用它当 basePrompt，避免退化成通用文案
          sourcePrompt: remix.prompt || "",
          productAssetId: product.id,
          actionId: remix.actionId,
          specId: remixSpec || remix.specId,
          styleIds: remixStyle ? [remixStyle] : [],
          colorIds: remixColors.filter(Boolean),
          target: target || undefined,
          title: remixTitle.trim() || remix.title,
          subtitle: remixSubtitle.trim(),
          points: remixPoints
            .split(/\r?\n/)
            .map((s) => s.trim())
            .filter(Boolean),
          customPrompt: remixPrompt.trim() === remix.prompt.trim() ? "" : remixPrompt.trim(),
        }),
      });
      setRemixResult(res);
      if (res.ok) {
        toast(res.mode === "model" ? `模型出图完成 ${res.galleryId ?? ""}` : `本机合成完成 ${res.galleryId ?? ""}`);
        void refreshHistory();
      } else {
        toast(res.error || "二次创作失败", true);
      }
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setRemixBusy(false);
    }
  }

  const specs = catalog?.specs || [];
  const styles = catalog?.styles || [];
  const need = tokens.filter((t) => !values[t]?.trim());
  const colorName = (id: string) => colors.find((c) => c.id === id)?.zh || id;

  const specOptions = (
    <select value={remix ? remixSpec : specId} onChange={(e) => (remix ? setRemixSpec(e.target.value) : setSpecId(e.target.value))}>
      {specs.map((s) => (
        <option key={s.id} value={s.id}>
          {s.id} {s.name} {s.width && s.height ? `${s.width}×${s.height}` : s.ratio}
        </option>
      ))}
      {!specs.length && <option value={remix ? remixSpec : specId}>{remix ? remixSpec : specId}</option>}
    </select>
  );

  const styleOptions = (
    <select value={remix ? remixStyle : styleId} onChange={(e) => (remix ? setRemixStyle(e.target.value) : setStyleId(e.target.value))}>
      <option value="">{remix ? "按选中版式" : "按模板 / 不额外指定"}</option>
      {styles.map((s) => (
        <option key={s.id} value={s.id}>
          {s.id} {s.zh || s.name}
        </option>
      ))}
    </select>
  );

  const targetOptions = (
    <select value={target} onChange={(e) => setTarget(e.target.value)}>
      <option value="">自动路由</option>
      {targets.map((t) => (
        <option key={t} value={t}>
          {t}
        </option>
      ))}
    </select>
  );

  const colorPicker = (
    <div className="swatches">
      {colors.map((c) => {
        const on = remixColors.includes(c.id);
        return (
          <button
            key={c.id}
            type="button"
            className={`swatch${on ? " on" : ""}`}
            onClick={() =>
              setRemixColors((cur) => {
                if (cur.includes(c.id)) {
                  const next = cur.filter((x) => x !== c.id);
                  return next.length ? next : cur;
                }
                return [...cur.slice(-1), c.id].slice(-2);
              })
            }
            title={`${c.id} ${c.zh}`}
          >
            <i style={{ background: c.hex }} />
            {c.id} {c.zh}
          </button>
        );
      })}
      {!colors.length && <span className="hint">主题色表没加载出来，按默认暖色走。</span>}
    </div>
  );

  return (
    <section className="page create">
      <div className="page-head">
        <div>
          <div className="crumb">
            <Link href={remix ? "/library" : "/"} className="hint">
              ← {remix ? "返回图库" : "返回发现"}
            </Link>
          </div>
          <h1>{remix ? "二次创作" : "创作台"}</h1>
          <p className="desc">
            {remix
              ? `沿用 ${remix.code} · ${remix.title} 的版式参数，把你的产品图换进去重排一张新图。参数默认收起，要改再展开。`
              : "选一套模板，填上你的主体，生成同款画面；生成结果会自动进图库，可继续精修或用作画布素材。"}
          </p>
        </div>
        <span className="spacer" />
        {remix ? (
          <span className="chip">
            {KIND_LABEL[remix.kind]} {remix.code} · {remix.aspect || "按版式"}
          </span>
        ) : (
          selected && (
            <span className="chip">
              {selected.code} · {selected.aspect} · {selected.actionId}
            </span>
          )
        )}
      </div>

      {remixError && (
        <div className="errbox" style={{ marginBottom: 14 }}>
          <b>二次创作没加载起来</b>
          <p>{remixError}</p>
          <p className="hint">回图库重新点一次「二次创作」，或直接在本页选模板生成。</p>
        </div>
      )}

      {/* ================= 二次创作 ================= */}
      {remix && (
        <>
          <div className="panel" style={{ marginBottom: 16 }}>
            <div className="remix">
              <div className="remix-src">
                {remix.img ? (
                  <img src={remix.img} alt={remix.code} onClick={() => setLb(remix.img)} />
                ) : (
                  <div style={{ padding: 40, textAlign: "center", color: "#b7a99a" }}>无预览图</div>
                )}
                <div className="cap">
                  <b>
                    {remix.code} · {remix.title}
                  </b>
                  <div className="tagrow" style={{ margin: "6px 0 0" }}>
                    <span className="chip">{KIND_LABEL[remix.kind]}</span>
                    <span className="chip">{remix.aspect || "按版式"}</span>
                    <span className="chip">{remix.actionId}</span>
                  </div>
                </div>
              </div>

              <div className="stack">
                <div
                  className={`uploader${product ? " on" : ""}`}
                  onClick={() => productFileRef.current?.click()}
                  role="button"
                  tabIndex={0}
                >
                  {product ? <img src={product.url} alt={product.name} /> : <span className="uph">＋</span>}
                  <div className="uptext">
                    <b>{productBusy ? "上传中…" : product ? product.name : "上传你的产品图"}</b>
                    <span className="hint">
                      {product ? `已入库 ${product.id} · 点这里换一张` : "白底或干净背景效果最好；上传后会进图库，可复用"}
                    </span>
                  </div>
                </div>
                <input
                  ref={productFileRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => {
                    void uploadProduct(e.target.files);
                    e.target.value = "";
                  }}
                />

                <div className="fieldgrid">
                  <label className="f">
                    商品 / 主题
                    <input value={remixTitle} onChange={(e) => setRemixTitle(e.target.value)} placeholder={`例：${remix.title}`} />
                  </label>
                  <label className="f">
                    一句话卖点
                    <input
                      value={remixSubtitle}
                      onChange={(e) => setRemixSubtitle(e.target.value)}
                      placeholder="例：10 秒还原一杯手冲"
                    />
                  </label>
                </div>

                <label className="f" style={{ maxWidth: "none" }}>
                  核心卖点（每行一条，3～5 条）
                  <textarea
                    value={remixPoints}
                    onChange={(e) => setRemixPoints(e.target.value)}
                    rows={4}
                    placeholder={"单一产地豆，48 小时冷萃\n0 糖 0 脂，只有咖啡本味\n独立小包装，办公室随手冲"}
                  />
                </label>

                <div className="row" style={{ alignItems: "center" }}>
                  <button className="primary big" onClick={() => void generateRemix()} disabled={remixBusy || productBusy}>
                    {remixBusy ? "生成中…" : "用这套版式生成"}
                  </button>
                  <span className="hint">{product ? "版式 / 画风 / 配色都在下面的参数设置里，默认收起" : "先上传产品图，再生成"}</span>
                </div>

                <Fold
                  title="参数设置"
                  defaultOpen={false}
                  summary={
                    <>
                      <span className="chip">
                        {KIND_LABEL[remix.kind]} {remix.code}
                      </span>
                      <span className="chip">{remixSpec || remix.specId}</span>
                      <span className="chip">{remixStyle ? `画风 ${remixStyle}` : "画风 按版式"}</span>
                      {remixColors[0] && <span className="chip">主色 {colorName(remixColors[0])}</span>}
                      {remixColors[1] && <span className="chip">点缀 {colorName(remixColors[1])}</span>}
                    </>
                  }
                >
                  <div className="hint" style={{ margin: "10px 0 8px" }}>
                    {remix.kind === "case"
                      ? "提示词已带入选中案例的原文；画幅、画风、配色按通用版式默认，可按需调整。"
                      : "这些都来自你选中的那张图，改完再点一次生成即可。"}
                  </div>
                  <div className="fieldgrid">
                    <label className="f">画幅{specOptions}</label>
                    <label className="f">画风{styleOptions}</label>
                    <label className="f">执行器{targetOptions}</label>
                  </div>
                  <div style={{ marginTop: 10 }}>
                    <span className="text-[11.5px] text-muted">主色 / 点缀色（最多两个，先主后点缀）</span>
                    <div style={{ marginTop: 6 }}>{colorPicker}</div>
                  </div>
                  <label className="f" style={{ maxWidth: "none", marginTop: 10 }}>
                    提示词（已带入选中{KIND_LABEL[remix.kind]}的原文，可继续改）
                    <textarea value={remixPrompt} onChange={(e) => setRemixPrompt(e.target.value)} rows={6} />
                  </label>
                </Fold>
              </div>
            </div>
          </div>

          <div className="panel">
            <h3>结果</h3>
            {remixResult?.ok && remixResult.galleryId ? (
              <>
                <div className="genout">
                  <img
                    src={assetUrl(remixResult.galleryId)}
                    alt="二次创作结果"
                    onClick={() => setLb(assetUrl(remixResult.galleryId!))}
                  />
                </div>
                <div className="row" style={{ marginTop: 10 }}>
                  <span className="hint">
                    {remixResult.mode === "model"
                      ? `模型出图 · ${remixResult.executorId}`
                      : "本机版式合成 · 没接图生图模型时的兜底"}{" "}
                    · {remixResult.galleryId}
                  </span>
                  <span className="spacer" />
                  <Link className="navpill" href={`/tools?id=${encodeURIComponent(remixResult.galleryId)}`}>
                    去工具台精修
                  </Link>
                  <Link className="navpill" href={`/create?remix=${remix.kind}:${encodeURIComponent(remix.code)}`}>
                    换一组参数再来
                  </Link>
                </div>
              </>
            ) : remixResult ? (
              <div className="errbox">
                <b>没生成成功</b>
                <p>{remixResult.error || "执行器没返回结果"}</p>
              </div>
            ) : (
              <div className="genplaceholder">
                <span>成品会出现在这里</span>
                <span className="hint">接上图生图模型时走模型；只有 mock 时自动回落到本机版式合成，保证一定有图。</span>
              </div>
            )}
          </div>
        </>
      )}

      {/* ================= 普通创作台 ================= */}
      {!remix && (
        <>
          <div className="panel agent">
            <div className="agent-head">
              <h3>智能体 · 说一句需求，自动配版式 / 画风 / 主题色</h3>
              <span className="hint">按 handraw-style 的「智能推荐 + 补齐」思路，不用先翻编号</span>
            </div>
            <div className="agent-input">
              <textarea
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                rows={2}
                placeholder="例：猫咪在窗台晒太阳的治愈插画，秋天午后；或「二十四节气·秋分的国风海报」"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void recommend();
                }}
              />
              <div className="agent-controls">
                <div className="seg">
                  {AGENT_MODES.map(([k, label, tip]) => (
                    <button key={k} className={`segbtn${agentMode === k ? " on" : ""}`} title={tip} onClick={() => setAgentMode(k)}>
                      {label}
                    </button>
                  ))}
                </div>
                <button className="primary" onClick={() => void recommend()} disabled={agentBusy}>
                  {agentBusy ? "分析中…" : "推荐组合"}
                </button>
                <span className="hint">⌘/Ctrl + Enter 发送</span>
              </div>
            </div>
            <div className="agent-samples">
              {AGENT_SAMPLES.map((s) => (
                <button key={s} className="chipbtn" onClick={() => setBrief(s)}>
                  {s}
                </button>
              ))}
            </div>

            {agent && (
              <div className="agent-result">
                <div className="agent-main">
                  {agent.template && (
                    <button
                      className="agent-thumb"
                      onClick={() => {
                        const cover =
                          (agent.template!.thumbs && agent.template!.thumbs[0]) || (agent.template!.image ? refUrl(agent.template!.image) : "");
                        if (cover) setLb(cover);
                      }}
                    >
                      {(() => {
                        const cover =
                          (agent.template!.thumbs && agent.template!.thumbs[0]) || (agent.template!.image ? refUrl(agent.template!.image) : "");
                        return cover ? <img src={cover} alt="" /> : <span className="fph">无图</span>;
                      })()}
                    </button>
                  )}
                  <div className="agent-picks">
                    <div className="tagrow">
                      {agent.template && (
                        <span className="chip on">
                          版式 {agent.template.code} · {agent.template.title}
                        </span>
                      )}
                      {agent.style && (
                        <span className="chip">
                          画风 {agent.style.id} · {agent.style.name}
                        </span>
                      )}
                      {agent.colors?.map((c, i) => (
                        <span key={c.id} className="chip">
                          {i === 0 ? "主色" : "点缀"} {c.id} · {c.zh}
                        </span>
                      ))}
                    </div>
                    <ul className="agent-reasons">
                      {(agent.reasons || []).map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <Fold
                  title="推荐理由与提示词"
                  defaultOpen={false}
                  summary={<span className="hint">版式 / 画风 / 主题色已落到下面，这里只是原文</span>}
                >
                  <div className="agent-prompt">
                    <div className="agent-tabs">
                      <button className={`segbtn${agentLang === "zh" ? " on" : ""}`} onClick={() => setAgentLang("zh")}>
                        中文提示词
                      </button>
                      <button className={`segbtn${agentLang === "en" ? " on" : ""}`} onClick={() => setAgentLang("en")}>
                        English
                      </button>
                      <span className="spacer" />
                      <button
                        className="ghost"
                        onClick={() => {
                          const text = `【中文】\n${agent.promptZh || ""}\n\n【English】\n${agent.promptEn || ""}`;
                          void navigator.clipboard?.writeText(text);
                          toast("中英双语提示词已复制");
                        }}
                      >
                        复制双语
                      </button>
                      <button className="primary" onClick={applyAgent}>
                        套用这套方案
                      </button>
                    </div>
                    <pre>{agentLang === "zh" ? agent.promptZh : agent.promptEn}</pre>
                  </div>
                </Fold>
              </div>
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
                    <button key={t.code} className={`tplitem${t.code === code ? " on" : ""}`} onClick={() => selectTemplate(t)}>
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
            </div>

            <div className="stack">
              {selected && (
                <div className="panel">
                  <h3>2 · 填主体</h3>
                  {tokens.length > 0 && (
                    <div className="tokens">
                      {tokens.map((t) => (
                        <label key={t} className="token">
                          <span className="lbl">
                            {t}
                            {!values[t]?.trim() && <i className="need">待填</i>}
                          </span>
                          <input
                            value={values[t] || ""}
                            onChange={(e) => setValues((v) => ({ ...v, [t]: e.target.value }))}
                            placeholder={`写上${t}`}
                          />
                        </label>
                      ))}
                    </div>
                  )}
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
                    <span className="hint">
                      {need.length ? `还有 ${need.length} 个主体位没填：${need.join(" / ")}` : "主体位已填满，可直接生成"}
                    </span>
                  </div>

                  <div style={{ marginTop: 12 }}>
                    <Fold
                      title="参数设置"
                      defaultOpen={false}
                      summary={
                        <>
                          <span className="chip">
                            版式 {selected.code} · {selected.title}
                          </span>
                          <span className="chip">{specId || selected.specId}</span>
                          <span className="chip">{styleId ? `画风 ${styleId}` : "画风 按模板"}</span>
                        </>
                      }
                    >
                      <div className="fieldgrid" style={{ marginTop: 10 }}>
                        <label className="f">画幅{specOptions}</label>
                        <label className="f">风格{styleOptions}</label>
                        <label className="f">执行器{targetOptions}</label>
                      </div>
                      <div className="tplmeta" style={{ marginTop: 10 }}>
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
                      {(selected.thumbs?.length ?? 0) > 0 && (
                        <div className="tplthumbs">
                          {selected.thumbs!.map((u) => (
                            <img key={u} src={u} alt="" loading="lazy" onClick={() => setLb(u)} />
                          ))}
                        </div>
                      )}
                      <label className="f" style={{ maxWidth: "none" }}>
                        最终提示词（可继续改）
                        <textarea
                          value={prompt}
                          onChange={(e) => {
                            setPrompt(e.target.value);
                          }}
                          rows={6}
                        />
                      </label>
                    </Fold>
                  </div>
                </div>
              )}

              <div className="panel">
                <h3>3 · 结果</h3>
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
                    <p className="hint">检查 milktea.config.json 里的执行器配置（未接模型时会落到 mock）。</p>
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
        </>
      )}

      {lb && <Lightbox items={[{ src: lb, caption: "预览" }]} index={0} onIndex={() => {}} onClose={() => setLb(null)} />}
      {toastView}
    </section>
  );
}
