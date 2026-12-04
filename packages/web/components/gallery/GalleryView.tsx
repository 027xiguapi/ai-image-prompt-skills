"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, assetUrl, codeOf, fmtBytes, groupOf, isImageEntry } from "@/lib/api";
import type { GalleryDoc, GalleryEntry, GalleryStats, LightboxItem } from "@/lib/types";
import { Lightbox } from "@/components/Lightbox";
import { ReactionButtons } from "@/components/ReactionButtons";
import { useToast } from "@/components/Toast";

const GROUPS: [string, string][] = [
  ["all", "全部"],
  ["image", "图片"],
  ["text", "文本"],
  ["design", "设计稿"],
  ["deliverable", "交付包"],
  ["canvas", "画布"],
  ["snapshot", "快照"],
];

const CAP_BYTES = 200 * 1024 * 1024;

export function GalleryView() {
  const router = useRouter();
  const { toast, toastView } = useToast();
  const [entries, setEntries] = useState<GalleryEntry[]>([]);
  const [stats, setStats] = useState<GalleryStats | null>(null);
  const [filter, setFilter] = useState("all");
  const [zoom, setZoom] = useState(1);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lb, setLb] = useState<{ items: LightboxItem[]; index: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      const data = await api<GalleryDoc>("/gallery?limit=200");
      setEntries(data.entries || []);
      setStats(data.stats);
    } catch (e) {
      toast((e as Error).message, true);
    }
  }, [toast]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: entries.length, image: 0, text: 0, design: 0, deliverable: 0, canvas: 0, snapshot: 0 };
    for (const e of entries) c[groupOf(e)] = (c[groupOf(e)] || 0) + 1;
    return c;
  }, [entries]);

  const rows = useMemo(() => {
    const list = entries.map((e, i) => ({ e, i }));
    return filter === "all" ? list : list.filter(({ e }) => groupOf(e) === filter);
  }, [entries, filter]);

  const zoomList = useMemo<LightboxItem[]>(
    () =>
      rows
        .filter(({ e }) => isImageEntry(e))
        .map(({ e, i }) => {
          const label = e.note || e.actionId || groupOf(e);
          const size = e.width && e.height ? `${e.width}×${e.height}` : e.mime;
          return { src: assetUrl(e.id), caption: `${codeOf(i)} · ${label} · ${size}` };
        }),
    [rows],
  );

  async function upload(files: FileList | null) {
    if (!files || !files.length) return;
    setBusy(true);
    for (const file of Array.from(files)) {
      if (!file.type.startsWith("image/")) {
        toast(`${file.name} 不是图片`, true);
        continue;
      }
      const b64 = await new Promise<string>((resolve) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result).split(",")[1] || "");
        fr.readAsDataURL(file);
      });
      if (!b64) continue;
      try {
        const res = await api<{ entry: GalleryEntry }>("/gallery", {
          method: "POST",
          body: JSON.stringify({ b64, mime: file.type, tags: ["upload"], note: file.name }),
        });
        toast(`已入库 ${res.entry.id}（${fmtBytes(res.entry.bytes)}）`);
      } catch (e) {
        toast((e as Error).message, true);
      }
    }
    setBusy(false);
    await refresh();
  }

  function downloadEntry(e: GalleryEntry) {
    const a = document.createElement("a");
    a.href = assetUrl(e.id);
    a.download = e.note ? `${e.note}.zip` : `${e.id}.zip`;
    a.click();
  }

  const pct = stats ? Math.min(100, (stats.bytes / CAP_BYTES) * 100) : 0;

  return (
    <section
      className="page"
      style={dragging ? { boxShadow: "inset 0 0 0 3px rgba(161,58,43,.18)" } : undefined}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void upload(e.dataTransfer.files);
      }}
    >
      <div className="page-head">
        <div>
          <h1>资产编号画廊</h1>
          <p className="desc">
            按 sha256 去重的产物台账：原图、压缩、本机编辑、画布、快照都在同一条编号序列里。点卡片进工具台，卡片下方点「⤢ 放大」看大图。
          </p>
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

      <div className="filters">
        {GROUPS.map(([k, label]) => (
          <button key={k} className={`chipbtn${filter === k ? " on" : ""}`} onClick={() => setFilter(k)}>
            {label}
            <span className="c">{counts[k] || 0}</span>
          </button>
        ))}
      </div>

      <div className="barwrap">
        <div className="bar">
          <i style={{ width: `${Math.max(1.5, pct).toFixed(1)}%` }} />
        </div>
        <div className="barlabel">
          {entries.length} 项 · {stats?.providers ?? 0} 个 target · 占用 {stats ? fmtBytes(stats.bytes) : "0B"} / 200MB
        </div>
      </div>

      <div className="row" style={{ marginBottom: 16 }}>
        <button className="primary" onClick={() => fileRef.current?.click()} disabled={busy}>
          {busy ? "上传中…" : "上传图片"}
        </button>
        <button className="ghost" onClick={() => void refresh()}>
          刷新
        </button>
        <span className="hint">也可以直接把图片拖到本页</span>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            void upload(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      <div className={`cardgrid${zoom === 2 ? " big" : ""}`}>
        {!rows.length && <div className="empty">还没有这类产物 —— 上传一张图片，或回旧页面用工具生成一张。</div>}
        {rows.map(({ e, i }) => {
          const kind = groupOf(e);
          const img = isImageEntry(e);
          const label = e.note || e.actionId || kind;
          return (
            <div
              key={e.id + i}
              className={`tile${zoom === 2 ? " big" : ""}`}
              onClick={() => {
                if (e.kind === "design") router.push(`/canvas?design=${encodeURIComponent(e.id)}`);
                else if (e.kind === "deliverable") downloadEntry(e);
                else router.push(`/tools?id=${encodeURIComponent(e.id)}`);
              }}
            >
              <div className={`shot${img || e.kind === "design" ? " hasimg" : ""}`}>
                {img ? (
                  <img src={assetUrl(e.id)} alt={e.id} loading="lazy" />
                ) : (
                  <span className="ph">{e.kind === "design" ? "设计稿" : e.kind === "deliverable" ? "交付包 ZIP" : kind}</span>
                )}
              </div>
              <div className="cap">
                <span className="code">{codeOf(i)}</span>
                <span className="name" title={e.id}>
                  {label}
                </span>
                <span className="sz">{fmtBytes(e.bytes)}</span>
              </div>
              {img && (
                <div className="cardacts">
                  <button
                    className="actbtn"
                    title="放进画布继续修改"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      router.push(`/canvas?asset=${encodeURIComponent(e.id)}`);
                    }}
                  >
                    ◱ 画布
                  </button>
                  <button
                    className="actbtn"
                    title="放大查看"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      const idx = zoomList.findIndex((x) => x.src === assetUrl(e.id));
                      setLb({ items: zoomList, index: idx >= 0 ? idx : 0 });
                    }}
                  >
                    ⤢ 放大
                  </button>
                  <ReactionButtons kind="asset" id={e.id} />
                  {e.oss?.status === "ok" && e.oss.url && (
                    <button
                      className="actbtn"
                      title="复制七牛 CDN 外链"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        const link = e.oss?.url ?? "";
                        void navigator.clipboard
                          .writeText(link)
                          .then(() => toast("已复制七牛外链"))
                          .catch(() => toast("复制失败：浏览器未授权剪贴板", true));
                      }}
                    >
                      ⧉ 外链
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {lb && (
        <Lightbox items={lb.items} index={lb.index} onIndex={(i) => setLb({ ...lb, index: i })} onClose={() => setLb(null)} />
      )}
      {toastView}
    </section>
  );
}
