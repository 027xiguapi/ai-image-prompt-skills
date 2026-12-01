"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { api, assetUrl, codeOf, fmtBytes, isImageEntry } from "@/lib/api";
import type { GalleryDoc, GalleryEntry, LightboxItem, ToolResult } from "@/lib/types";
import { Lightbox } from "@/components/Lightbox";
import { OpsPanel } from "@/components/ops/OpsPanel";
import { useToast } from "@/components/Toast";

const TASKS = [
  { id: "compress", label: "压缩 A-008" },
  { id: "resize", label: "改尺寸 A-009" },
  { id: "format", label: "转格式 A-010" },
  { id: "upscale", label: "放大 A-006" },
  { id: "cutout", label: "去背景 A-004" },
  { id: "ocr", label: "文字识别 A-011" },
];

export function ToolsView({ id }: { id: string | null }) {
  const router = useRouter();
  const { toast, toastView } = useToast();
  const [entry, setEntry] = useState<GalleryEntry | null>(null);
  const [images, setImages] = useState<GalleryEntry[]>([]);
  const [task, setTask] = useState("compress");
  const [format, setFormat] = useState("webp");
  const [quality, setQuality] = useState(70);
  const [width, setWidth] = useState(600);
  const [height, setHeight] = useState(600);
  const [scale, setScale] = useState(2);
  const [tolerance, setTolerance] = useState(24);
  const [lang, setLang] = useState("chi_sim");
  const [busy, setBusy] = useState(false);
  const [lb, setLb] = useState<{ items: LightboxItem[]; index: number } | null>(null);

  const load = useCallback(
    async (assetId: string) => {
      try {
        const [one, all] = await Promise.all([
          api<{ entry: GalleryEntry }>(`/gallery?id=${encodeURIComponent(assetId)}`),
          api<GalleryDoc>("/gallery?limit=200&media=image"),
        ]);
        setEntry(one.entry);
        setImages(all.entries || []);
      } catch (e) {
        toast(`加载失败：${(e as Error).message}`, true);
      }
    },
    [toast],
  );

  useEffect(() => {
    if (id) void load(id);
  }, [id, load]);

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

  async function run() {
    if (!entry) return;
    setBusy(true);
    const body: Record<string, unknown> = { assetId: entry.id, task };
    if (task === "compress") Object.assign(body, { quality, format });
    if (task === "resize") Object.assign(body, { width, height, format });
    if (task === "format") Object.assign(body, { format });
    if (task === "upscale") Object.assign(body, { scale, format });
    if (task === "cutout") Object.assign(body, { tolerance });
    if (task === "ocr") Object.assign(body, { lang });
    try {
      const res = await api<ToolResult>("/tools", { method: "POST", body: JSON.stringify(body) });
      const delta =
        typeof res.raw?.bytesAfter === "number" && res.bytesBefore
          ? ` · ${fmtBytes(res.bytesBefore)} → ${fmtBytes(Number(res.raw.bytesAfter))}`
          : "";
      toast(`${task} 完成${delta}`);
      setEntry(res.entry);
      router.replace(`/tools?id=${encodeURIComponent(res.entry.id)}`);
      void load(res.entry.id);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  if (!id) {
    return (
      <section className="page">
        <div className="page-head">
          <div>
            <h1>工具</h1>
            <p className="desc">从画廊或图库里选一张图，再回来用本机离线工具处理。</p>
          </div>
        </div>
        <div className="empty" style={{ marginTop: 20 }}>
          还没选资产 —— <Link href="/">回画廊选一张</Link>
        </div>
        {toastView}
      </section>
    );
  }

  const img = entry && isImageEntry(entry);

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <div className="crumb">
            <Link href="/" className="hint">
              ← 返回画廊
            </Link>
          </div>
          <h1>{entry ? entry.note || entry.actionId || entry.kind : "载入中…"}</h1>
          <p className="desc">{entry ? `${entry.id} · ${entry.mime} · ${fmtBytes(entry.bytes)}` : id}</p>
        </div>
        <span className="spacer" />
        <Link className="navpill" href="/">
          重选
        </Link>
      </div>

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
          <div className="panel">
            <h3>本机工具（离线）</h3>
            <div className="row">
              <label className="f">
                工具
                <select value={task} onChange={(e) => setTask(e.target.value)}>
                  {TASKS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="f">
                格式
                <select value={format} onChange={(e) => setFormat(e.target.value)}>
                  <option>webp</option>
                  <option>jpeg</option>
                  <option>png</option>
                  <option>avif</option>
                </select>
              </label>
              <label className="f">
                质量
                <input type="number" min={1} max={100} value={quality} onChange={(e) => setQuality(Number(e.target.value))} />
              </label>
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              {task === "resize" && (
                <>
                  <label className="f">
                    宽
                    <input type="number" value={width} onChange={(e) => setWidth(Number(e.target.value))} />
                  </label>
                  <label className="f">
                    高
                    <input type="number" value={height} onChange={(e) => setHeight(Number(e.target.value))} />
                  </label>
                </>
              )}
              {task === "upscale" && (
                <label className="f">
                  倍数
                  <input type="number" step={0.5} value={scale} onChange={(e) => setScale(Number(e.target.value))} />
                </label>
              )}
              {task === "cutout" && (
                <label className="f">
                  容差
                  <input type="number" value={tolerance} onChange={(e) => setTolerance(Number(e.target.value))} />
                </label>
              )}
              {task === "ocr" && (
                <label className="f">
                  语言
                  <select value={lang} onChange={(e) => setLang(e.target.value)}>
                    <option value="chi_sim">简体中文</option>
                    <option value="eng">English</option>
                    <option value="chi_sim+eng">中英混排</option>
                    <option value="jpn">日本語</option>
                  </select>
                </label>
              )}
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              <button className="primary" onClick={() => void run()} disabled={!img || busy}>
                {busy ? "执行中…" : "执行"}
              </button>
              <span className="hint">{img ? "结果会作为一个新的资产入库" : "当前资产不是位图，工具不可用"}</span>
            </div>
          </div>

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

      {lb && <Lightbox items={lb.items} index={lb.index} onIndex={(i) => setLb({ ...lb, index: i })} onClose={() => setLb(null)} />}
      {toastView}
    </section>
  );
}
