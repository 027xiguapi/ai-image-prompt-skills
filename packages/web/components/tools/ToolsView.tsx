"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { api, assetUrl, codeOf, fmtBytes, isImageEntry, localAssetUrl } from "@/lib/api";
import type { GalleryDoc, GalleryEntry, LightboxItem, ToolResult } from "@/lib/types";
import { Lightbox } from "@/components/Lightbox";
import { OpsPanel } from "@/components/ops/OpsPanel";
import { useToast } from "@/components/Toast";

const TASKS = [
  { id: "cutout", label: "删除背景 A-004" },
  { id: "compress", label: "压缩 A-008" },
  { id: "resize", label: "改尺寸 A-009" },
  { id: "format", label: "转格式 A-010" },
  { id: "upscale", label: "放大 A-006" },
  { id: "ocr", label: "文字识别 A-011" },
];

const TASK_HINT: Record<string, string> = {
  cutout: "按边缘连通区域抠掉纯色底；宿主装了 ML 抠图依赖时自动改用模型。输出 PNG，保留透明通道。",
  compress: "只压体积，不动尺寸；webp / avif 通常比 jpeg 再小一截。",
  resize: "按指定宽高重采样，不裁切，比例会被拉伸。",
  format: "只换容器格式，像素不变。",
  upscale: "本机放大用重采样，适合小幅补分辨率；要生成式超分请走创作台。",
  ocr: "识别已有图里的文字，结果作为 text 条目入库存，不改原图。",
};

const NEEDS: Record<string, string[]> = {
  compress: ["format", "quality"],
  resize: ["width", "height", "format"],
  format: ["format"],
  upscale: ["scale", "format"],
  cutout: ["tolerance"],
  ocr: ["lang"],
};

const MAX_UPLOAD = 12 * 1024 * 1024;
const MAX_BATCH = 60;

type ToolParams = {
  task: string;
  format: string;
  quality: number;
  width: number;
  height: number;
  scale: number;
  tolerance: number;
  lang: string;
};

const DEFAULT_PARAMS: ToolParams = {
  task: "cutout",
  format: "webp",
  quality: 70,
  width: 600,
  height: 600,
  scale: 2,
  tolerance: 24,
  lang: "chi_sim",
};

type Compare = {
  before: GalleryEntry;
  after: GalleryEntry;
  raw?: Record<string, unknown>;
  latencyMs?: number;
};

type BatchItem = {
  asset: GalleryEntry;
  status: "idle" | "running" | "done" | "error";
  result?: GalleryEntry;
  message?: string;
};

function bodyFor(assetId: string, p: ToolParams): Record<string, unknown> {
  const body: Record<string, unknown> = { assetId, task: p.task };
  if (p.task === "compress") Object.assign(body, { quality: p.quality, format: p.format });
  if (p.task === "resize") Object.assign(body, { width: p.width, height: p.height, format: p.format });
  if (p.task === "format") Object.assign(body, { format: p.format });
  if (p.task === "upscale") Object.assign(body, { scale: p.scale, format: p.format });
  if (p.task === "cutout") Object.assign(body, { tolerance: p.tolerance });
  if (p.task === "ocr") Object.assign(body, { lang: p.lang });
  return body;
}

function taskLabel(id: string): string {
  return TASKS.find((t) => t.id === id)?.label ?? id;
}

export function ToolsView({ id, ids, task }: { id: string | null; ids?: string | null; task?: string | null }) {
  const router = useRouter();
  const { toast, toastView } = useToast();
  const [entry, setEntry] = useState<GalleryEntry | null>(null);
  const [images, setImages] = useState<GalleryEntry[]>([]);
  // 首页工具宫格会带 ?task=cutout 之类过来，落地先把对应工具选上
  const [params, setParams] = useState<ToolParams>(() =>
    task && TASKS.some((t) => t.id === task) ? { ...DEFAULT_PARAMS, task } : DEFAULT_PARAMS,
  );
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [drag, setDrag] = useState(false);
  const [compare, setCompare] = useState<Compare | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [batch, setBatch] = useState<BatchItem[]>([]);
  const [summary, setSummary] = useState<{ ok: number; fail: number } | null>(null);
  const [lb, setLb] = useState<{ items: LightboxItem[]; index: number } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const stopRef = useRef(false);

  const batchIds = useMemo(() => (ids ? ids.split(",").map((s) => s.trim()).filter(Boolean) : []), [ids]);
  const isBatch = !id && batchIds.length > 0;
  const isLanding = !id && !isBatch;

  const refreshGallery = useCallback(async () => {
    try {
      const data = await api<GalleryDoc>("/gallery?limit=200&media=image");
      setImages((data.entries || []).filter((e) => isImageEntry(e)));
    } catch (e) {
      toast(`画廊加载失败：${(e as Error).message}`, true);
    }
  }, [toast]);

  useEffect(() => {
    void refreshGallery();
  }, [refreshGallery]);

  const load = useCallback(
    async (assetId: string) => {
      try {
        const one = await api<{ entry: GalleryEntry }>(`/gallery?id=${encodeURIComponent(assetId)}`);
        setEntry(one.entry);
      } catch (e) {
        toast(`加载失败：${(e as Error).message}`, true);
      }
    },
    [toast],
  );

  useEffect(() => {
    if (id) void load(id);
  }, [id, load]);

  // 批量模式：把 URL 里的 ids 逐个取回条目
  useEffect(() => {
    if (!isBatch) return;
    let dead = false;
    (async () => {
      const rows: BatchItem[] = [];
      for (const bid of batchIds) {
        try {
          const res = await api<{ entry: GalleryEntry }>(`/gallery?id=${encodeURIComponent(bid)}`);
          rows.push({ asset: res.entry, status: "idle" });
        } catch {
          /* 取不到的条目先跳过，末尾提示 */
        }
      }
      if (dead) return;
      setBatch(rows);
      setSummary(null);
      if (rows.length < batchIds.length) toast(`${batchIds.length - rows.length} 张取不到，已跳过`, true);
    })();
    return () => {
      dead = true;
    };
  }, [isBatch, batchIds, toast]);

  const index = useMemo(() => (entry ? images.findIndex((x) => x.id === entry.id) : -1), [entry, images]);

  const lbList = useMemo<LightboxItem[]>(
    () =>
      images.map((x) => {
        const i = images.findIndex((y) => y.id === x.id);
        const size = x.width && x.height ? `${x.width}×${x.height}` : x.mime;
        return { src: assetUrl(x.id), caption: `${codeOf(i)} · ${x.note || x.actionId || x.kind} · ${size}` };
      }),
    [images],
  );

  const upload = useCallback(
    async (files: File[]) => {
      if (!files.length) return;
      setUploading(true);
      const added: string[] = [];
      for (const file of files) {
        if (!file.type.startsWith("image/")) {
          toast(`${file.name} 不是图片，已跳过`, true);
          continue;
        }
        if (file.size > MAX_UPLOAD) {
          toast(`${file.name} 超过 ${fmtBytes(MAX_UPLOAD)}，已跳过`, true);
          continue;
        }
        try {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result ?? ""));
            reader.onerror = () => reject(reader.error ?? new Error("读取文件失败"));
            reader.readAsDataURL(file);
          });
          const comma = dataUrl.indexOf(",");
          const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : "";
          if (!b64) throw new Error("读取文件失败");
          const res = await api<{ entry: GalleryEntry }>("/gallery", {
            method: "POST",
            body: JSON.stringify({
              b64,
              mime: file.type || "image/png",
              media: "image",
              tags: ["upload"],
              note: file.name,
            }),
          });
          added.push(res.entry.id);
        } catch (e) {
          toast(`${file.name}：${(e as Error).message}`, true);
        }
      }
      setUploading(false);
      if (!added.length) return;
      await refreshGallery();
      if (id) {
        const first = added[0];
        router.replace(`/tools?id=${encodeURIComponent(first)}`);
        void load(first);
        toast(`已上传 ${added.length} 张，先打开第一张`);
      } else {
        setSelected((prev) => [...prev, ...added].slice(0, MAX_BATCH));
        toast(`已上传 ${added.length} 张，已加入待处理`);
      }
    },
    [id, load, refreshGallery, router, toast],
  );

  const pickFiles = () => fileRef.current?.click();

  const run = async () => {
    if (!entry) return;
    setBusy(true);
    try {
      const res = await api<ToolResult>("/tools", { method: "POST", body: JSON.stringify(bodyFor(entry.id, params)) });
      toast(`${taskLabel(params.task)} 完成`);
      setCompare({ before: entry, after: res.entry, raw: res.raw, latencyMs: res.latencyMs });
      setEntry(res.entry);
      router.replace(`/tools?id=${encodeURIComponent(res.entry.id)}`);
      void load(res.entry.id);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const runBatch = async () => {
    if (!batch.length || busy) return;
    stopRef.current = false;
    setBusy(true);
    setSummary(null);
    let ok = 0;
    let fail = 0;
    const queue = batch.map((b) => b.asset);
    for (const asset of queue) {
      if (stopRef.current) break;
      setBatch((prev) => prev.map((b) => (b.asset.id === asset.id ? { ...b, status: "running", message: "处理中…" } : b)));
      try {
        const res = await api<ToolResult>("/tools", { method: "POST", body: JSON.stringify(bodyFor(asset.id, params)) });
        ok++;
        setBatch((prev) =>
          prev.map((b) =>
            b.asset.id === asset.id ? { ...b, status: "done", result: res.entry, message: fmtBytes(res.entry.bytes) } : b,
          ),
        );
      } catch (e) {
        fail++;
        setBatch((prev) =>
          prev.map((b) => (b.asset.id === asset.id ? { ...b, status: "error", message: (e as Error).message } : b)),
        );
      }
    }
    setSummary({ ok, fail });
    setBusy(false);
    toast(`批量完成：成功 ${ok}，失败 ${fail}${stopRef.current ? "（已手动停止）" : ""}`, fail > 0);
    await refreshGallery();
  };

  const download = async (target: GalleryEntry) => {
    try {
      const res = await fetch(localAssetUrl(target.id));
      if (!res.ok) throw new Error(`下载失败：HTTP ${res.status}`);
      const blob = await res.blob();
      const ext = /jpe?g/.test(target.mime)
        ? "jpg"
        : /webp/.test(target.mime)
          ? "webp"
          : /avif/.test(target.mime)
            ? "avif"
            : /gif/.test(target.mime)
              ? "gif"
              : /^text\//.test(target.mime)
                ? "txt"
                : "png";
      const safe = (target.note || "milktea").replace(/[\\/:*?"<>|\s]+/g, "-").slice(0, 48) || "milktea";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${safe}-${target.id.slice(0, 8)}.${ext}`;
      a.click();
      URL.revokeObjectURL(url);
      toast("已开始下载");
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  const toggleSelected = (assetId: string) => {
    setSelected((prev) =>
      prev.includes(assetId) ? prev.filter((x) => x !== assetId) : [...prev, assetId].slice(0, MAX_BATCH),
    );
  };

  const fileInput = (
    <input
      ref={fileRef}
      type="file"
      accept="image/*"
      multiple
      style={{ display: "none" }}
      onChange={(e) => {
        const files = Array.from(e.target.files ?? []);
        e.target.value = "";
        if (files.length) void upload(files);
      }}
    />
  );

  /* ---------------- 落地页：上传 + 多选 ---------------- */
  if (isLanding) {
    return (
      <section className="page">
        <div className="page-head">
          <div>
            <h1>工具</h1>
            <p className="desc">
              单张处理，或从画廊勾选多张一起跑。删除背景、压缩、改尺寸、转格式、放大、文字识别都在本机完成，结果各自入库。
            </p>
          </div>
        </div>

        <div
          className={`dropzone${drag ? " drag" : ""}`}
          role="button"
          tabIndex={0}
          onClick={pickFiles}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") pickFiles();
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            const files = Array.from(e.dataTransfer.files ?? []);
            if (files.length) void upload(files);
          }}
        >
          <b>{uploading ? "上传中…" : "把图片拖到这里，或点击选择（可多张）"}</b>
          <span>
            PNG / JPG / WebP / AVIF，单张 ≤ {fmtBytes(MAX_UPLOAD)}，一次最多 {MAX_BATCH} 张；上传后自动勾选，直接进批量。
          </span>
        </div>
        {fileInput}

        <div className="batchbar">
          <span className="hint">已选 {selected.length} 张</span>
          <button className="ghost" onClick={() => setSelected([])} disabled={!selected.length}>
            清空
          </button>
          <button
            className="ghost"
            onClick={() => setSelected(images.slice(0, MAX_BATCH).map((e) => e.id))}
            disabled={!images.length}
          >
            全选画廊
          </button>
          <span className="spacer" />
          <button
            className="primary"
            disabled={!selected.length}
            onClick={() => router.push(`/tools?ids=${selected.slice(0, MAX_BATCH).map(encodeURIComponent).join(",")}`)}
          >
            处理选中的 {selected.length} 张 →
          </button>
          <Link className="navpill" href="/">
            回画廊
          </Link>
        </div>

        <div className="panel" style={{ marginTop: 14 }}>
          <h3>从画廊选（{images.length}）</h3>
          {images.length === 0 ? (
            <span className="hint">画廊里还没有图片，先上传几张。</span>
          ) : (
            <div className="batchgrid">
              {images.map((a) => {
                const on = selected.includes(a.id);
                return (
                  <button
                    key={a.id}
                    className={`batchcell${on ? " on" : ""}`}
                    onClick={() => toggleSelected(a.id)}
                    title={`${a.note || a.id} · ${a.width && a.height ? `${a.width}×${a.height}` : a.mime}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={assetUrl(a.id)} alt={a.note || a.id} loading="lazy" />
                    <span className="mark">{on ? "✓" : ""}</span>
                    <span className="cap">{a.note || a.id}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        {toastView}
      </section>
    );
  }

  /* ---------------- 批量页 ---------------- */
  if (isBatch) {
    const finished = batch.filter((b) => b.status === "done" || b.status === "error").length;
    return (
      <section className="page">
        <div className="page-head">
          <div>
            <div className="crumb">
              <Link href="/tools" className="hint">
                ← 重新选图
              </Link>
            </div>
            <h1>批量工具</h1>
            <p className="desc">
              {batch.length} 张一起跑「{taskLabel(params.task)}」。参数只设一次，每张各出一条新资产；原图不改。
            </p>
          </div>
          <span className="spacer" />
          {busy && (
            <span className="hint">
              进度 {finished} / {batch.length}
            </span>
          )}
          {summary && (
            <span className="hint">
              成功 {summary.ok} · 失败 {summary.fail}
            </span>
          )}
        </div>

        <div className="cols" style={{ marginTop: 16 }}>
          <div className="stack">
            <div className="panel">
              <h3>待处理（{batch.length}）</h3>
              <div className="batchlist">
                {batch.map((b) => (
                  <div key={b.asset.id} className="bitem">
                    <span className={`btnum ${b.status}`}>{b.status === "done" ? "✓" : b.status === "error" ? "!" : "·"}</span>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      className="bthumb"
                      src={assetUrl(b.result && isImageEntry(b.result) ? b.result.id : b.asset.id)}
                      alt={b.asset.note || b.asset.id}
                      loading="lazy"
                    />
                    <div className="bmain">
                      <div className="lname">{b.asset.note || b.asset.id}</div>
                      <div className="hint">
                        {b.asset.width && b.asset.height ? `${b.asset.width}×${b.asset.height}` : b.asset.mime}
                        {b.result
                          ? ` → ${b.result.width && b.result.height ? `${b.result.width}×${b.result.height}` : b.result.mime}`
                          : ""}
                      </div>
                    </div>
                    <span className={`bstate ${b.status}`}>
                      {b.status === "idle"
                        ? "待处理"
                        : b.status === "running"
                          ? "处理中"
                          : b.status === "done"
                            ? b.message || "完成"
                            : b.message || "失败"}
                    </span>
                    {b.result && (
                      <span className="bacts">
                        <button className="actbtn" onClick={() => void download(b.result as GalleryEntry)}>
                          下载
                        </button>
                        <button
                          className="actbtn"
                          onClick={() => router.push(`/tools?id=${encodeURIComponent((b.result as GalleryEntry).id)}`)}
                        >
                          查看
                        </button>
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="stack">
            <ToolForm params={params} onChange={setParams} />
            <div className="panel">
              <div className="row">
                <button className="primary" onClick={() => void runBatch()} disabled={!batch.length || busy}>
                  {busy ? `处理中 ${finished}/${batch.length}` : `批量执行 ${batch.length} 张`}
                </button>
                <button onClick={() => (stopRef.current = true)} disabled={!busy}>
                  停止
                </button>
              </div>
              <p className="hint" style={{ marginTop: 8 }}>
                顺序执行，失败的单张不影响其他；OCR 的结果是文本条目，会显示在「查看」里。
              </p>
            </div>
          </div>
        </div>
        {toastView}
      </section>
    );
  }

  /* ---------------- 单张页 ---------------- */
  const img = entry && isImageEntry(entry);

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <div className="crumb">
            <Link href="/tools" className="hint">
              ← 重新选图
            </Link>
          </div>
          <h1>{entry ? entry.note || entry.actionId || entry.kind : "载入中…"}</h1>
          <p className="desc">{entry ? `${entry.id} · ${entry.mime} · ${fmtBytes(entry.bytes)}` : id}</p>
        </div>
        <span className="spacer" />
        <button className="navpill" onClick={pickFiles} disabled={uploading}>
          {uploading ? "上传中…" : "换一张"}
        </button>
      </div>

      {compare && (
        <div className="panel compare-panel">
          {(() => {
            const method = typeof compare.raw?.method === "string" ? compare.raw.method : "";
            const ratio = typeof compare.raw?.removedRatio === "number" ? compare.raw.removedRatio : undefined;
            return (
              <>
                <div className="cmphead">
                  <h3>前后对比</h3>
                  <span className="hint">
                    {fmtBytes(compare.before.bytes)} → {fmtBytes(compare.after.bytes)}
                    {method ? ` · ${method === "imgly-ml" ? "ML 抠图" : method === "flood-fill" ? "边缘泛洪" : method}` : ""}
                    {ratio !== undefined ? ` · 移除 ${(ratio * 100).toFixed(1)}% 像素` : ""}
                    {compare.latencyMs ? ` · ${compare.latencyMs} ms` : ""}
                  </span>
                  <span className="spacer" />
                  <button onClick={() => setCompare(null)}>收起</button>
                </div>
                <div className="cmp">
                  <figure>
                    <figcaption>原图 · {fmtBytes(compare.before.bytes)}</figcaption>
                    <div className="cmpimg">
                      <img src={assetUrl(compare.before.id)} alt="原图" />
                    </div>
                  </figure>
                  <figure>
                    <figcaption>
                      结果 · {fmtBytes(compare.after.bytes)}
                      {compare.after.mime === "image/png" ? " · 透明底" : ""}
                    </figcaption>
                    <div className="cmpimg">
                      <img src={assetUrl(compare.after.id)} alt="结果" />
                    </div>
                  </figure>
                </div>
                <div className="row" style={{ marginTop: 10 }}>
                  <button className="primary" onClick={() => void download(compare.after)} disabled={!img}>
                    下载结果
                  </button>
                  <span className="hint">下载文件名取自当前条目，扩展名按实际 mime 补。</span>
                </div>
              </>
            );
          })()}
        </div>
      )}

      <div className="cols" style={{ marginTop: 16 }}>
        <div className="stack">
          <div className="preview">
            {entry && img ? (
              <img
                src={assetUrl(entry.id)}
                alt={entry.id}
                onClick={() => {
                  const i = Math.max(0, index);
                  setLb({ items: lbList, index: i });
                }}
              />
            ) : entry?.text ? (
              <pre className="hint" style={{ whiteSpace: "pre-wrap", maxHeight: 360, overflow: "auto", color: "#2a2320" }}>
                {entry.text}
              </pre>
            ) : (
              <span className="hint">{entry ? `${entry.mime} 不支持预览` : "载入中…"}</span>
            )}
          </div>
          <div className="panel">
            <h3>条目信息</h3>
            <div className="kv">
              <b>编号</b>
              <span>{index >= 0 ? codeOf(index) : "-"}</span>
              <b>id</b>
              <span>{entry?.id || "-"}</span>
              <b>kind</b>
              <span>{entry ? `${entry.kind} / ${entry.media}` : "-"}</span>
              <b>mime</b>
              <span>{entry?.mime || "-"}</span>
              <b>bytes</b>
              <span>{entry ? fmtBytes(entry.bytes) : "-"}</span>
              <b>尺寸</b>
              <span>{entry?.width && entry?.height ? `${entry.width}×${entry.height}` : "-"}</span>
              <b>动作</b>
              <span>{entry?.actionId || "-"}</span>
              <b>父级</b>
              <span>{entry?.parentId || "-"}</span>
              <b>标签</b>
              <span>{(entry?.tags || []).join(", ") || "-"}</span>
              <b>时间</b>
              <span>{entry?.createdAt || "-"}</span>
            </div>
          </div>
        </div>

        <div className="stack">
          <ToolForm params={params} onChange={setParams}>
            <div className="row" style={{ marginTop: 12 }}>
              <button className="primary" onClick={() => void run()} disabled={!img || busy}>
                {busy ? "执行中…" : params.task === "cutout" ? "删除背景" : "执行"}
              </button>
              <span className="hint">{img ? "结果会作为一个新的资产入库，原图保留" : "当前资产不是位图，工具不可用"}</span>
            </div>
          </ToolForm>

          {entry?.text && (
            <div className="panel">
              <h3>文字识别</h3>
              <pre className="hint" style={{ whiteSpace: "pre-wrap", color: "#2a2320" }}>
                {entry.text.trim() || "(没有识别到文字)"}
              </pre>
            </div>
          )}

          {entry && img && (
            <OpsPanel
              entryId={entry.id}
              onDone={(next) => {
                setEntry(next);
                router.replace(`/tools?id=${encodeURIComponent(next.id)}`);
                void load(next.id);
              }}
            />
          )}
        </div>
      </div>

      {fileInput}
      {lb && <Lightbox items={lb.items} index={lb.index} onIndex={(i) => setLb({ ...lb, index: i })} onClose={() => setLb(null)} />}
      {toastView}
    </section>
  );
}

/* 共用参数表单：单张 / 批量同一套控件与说明 */
function ToolForm({
  params,
  onChange,
  children,
}: {
  params: ToolParams;
  onChange: (next: ToolParams) => void;
  children?: ReactNode;
}) {
  const needs = NEEDS[params.task] ?? [];
  const set = (patch: Partial<ToolParams>) => onChange({ ...params, ...patch });
  return (
    <div className="panel">
      <h3>工具参数</h3>
      <div className="row">
        <label className="f">
          工具
          <select value={params.task} onChange={(e) => set({ task: e.target.value })}>
            {TASKS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        {needs.includes("format") && (
          <label className="f">
            格式
            <select value={params.format} onChange={(e) => set({ format: e.target.value })}>
              <option>webp</option>
              <option>jpeg</option>
              <option>png</option>
              <option>avif</option>
            </select>
          </label>
        )}
        {needs.includes("quality") && (
          <label className="f">
            质量
            <input type="number" min={1} max={100} value={params.quality} onChange={(e) => set({ quality: Number(e.target.value) })} />
          </label>
        )}
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        {needs.includes("width") && (
          <label className="f">
            宽
            <input type="number" value={params.width} onChange={(e) => set({ width: Number(e.target.value) })} />
          </label>
        )}
        {needs.includes("height") && (
          <label className="f">
            高
            <input type="number" value={params.height} onChange={(e) => set({ height: Number(e.target.value) })} />
          </label>
        )}
        {needs.includes("scale") && (
          <label className="f">
            倍数
            <input type="number" step={0.5} value={params.scale} onChange={(e) => set({ scale: Number(e.target.value) })} />
          </label>
        )}
        {needs.includes("lang") && (
          <label className="f">
            语言
            <select value={params.lang} onChange={(e) => set({ lang: e.target.value })}>
              <option value="chi_sim">简体中文</option>
              <option value="eng">English</option>
              <option value="chi_sim+eng">中英混排</option>
              <option value="jpn">日本語</option>
            </select>
          </label>
        )}
      </div>
      {params.task === "cutout" && (
        <div className="row" style={{ marginTop: 8 }}>
          <input
            type="range"
            min={0}
            max={80}
            value={params.tolerance}
            onChange={(e) => set({ tolerance: Number(e.target.value) })}
            style={{ flex: 1 }}
          />
          <input
            type="number"
            min={0}
            max={255}
            value={params.tolerance}
            onChange={(e) => set({ tolerance: Number(e.target.value) })}
            style={{ width: 72 }}
          />
        </div>
      )}
      <p className="hint" style={{ marginTop: 8 }}>
        {TASK_HINT[params.task] || ""}
      </p>
      {children}
    </div>
  );
}
