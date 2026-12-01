"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, assetUrl, fmtBytes } from "@/lib/api";
import { canvasToTimeline } from "@/lib/convert";
import type { CanvasDoc, CanvasLayer, GalleryDoc, GalleryEntry, Timeline } from "@/lib/types";
import { useToast } from "@/components/Toast";

const STAGE_W = 720;
const ACTIONS = ["VA-002", "VA-001", "VA-008", "A-001"];

function newDoc(width: number, height: number, fps: number): CanvasDoc {
  return {
    version: 1,
    id: `canvas-${Date.now().toString(36)}`,
    width,
    height,
    fps,
    background: "#ffffff",
    layers: [],
    updatedAt: new Date().toISOString(),
  };
}

export function CanvasView() {
  const router = useRouter();
  const { toast, toastView } = useToast();
  const [doc, setDoc] = useState<CanvasDoc | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [cw, setCw] = useState(1080);
  const [ch, setCh] = useState(1920);
  const [fps, setFps] = useState(24);
  const [layerDur, setLayerDur] = useState(2);
  const [layerAction, setLayerAction] = useState("VA-002");
  const [assets, setAssets] = useState<GalleryEntry[]>([]);
  const [picked, setPicked] = useState<GalleryEntry | null>(null);
  const [saved, setSaved] = useState<GalleryEntry | null>(null);
  const [tick, setTick] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const images = useRef<Map<string, HTMLImageElement>>(new Map());
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);

  useEffect(() => {
    api<GalleryDoc>("/gallery?limit=60&media=image")
      .then((res) => setAssets((res.entries || []).filter((e) => e.mime.startsWith("image/") && e.kind === "asset")))
      .catch(() => setAssets([]));
  }, []);

  const stageH = useMemo(() => (doc ? Math.round((STAGE_W * doc.height) / doc.width) : Math.round((STAGE_W * 9) / 16)), [doc]);

  const ensureImage = useCallback((id: string) => {
    const cached = images.current.get(id);
    if (cached) return cached;
    const img = new Image();
    img.src = assetUrl(id);
    img.onload = () => setTick((t) => t + 1);
    images.current.set(id, img);
    return img;
  }, []);

  // 画舞台
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    canvas.width = STAGE_W;
    canvas.height = stageH;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!doc) {
      ctx.fillStyle = "#f3ede4";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#a39384";
      ctx.font = "14px sans-serif";
      ctx.fillText("点「新建画布」开始", 16, 30);
      return;
    }
    const s = canvas.width / doc.width;
    ctx.fillStyle = doc.background || "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const layer of [...doc.layers].sort((a, b) => a.z - b.z)) {
      ctx.save();
      ctx.globalAlpha = layer.opacity == null ? 1 : layer.opacity;
      if (layer.kind === "image" && layer.assetId) {
        const img = ensureImage(layer.assetId);
        if (img.complete && img.naturalWidth) {
          ctx.drawImage(img, layer.x * s, layer.y * s, layer.width * s, layer.height * s);
        } else {
          ctx.strokeStyle = "#d8cec0";
          ctx.strokeRect(layer.x * s, layer.y * s, layer.width * s, layer.height * s);
        }
      } else if (layer.kind === "text") {
        ctx.fillStyle = "#2a2320";
        ctx.font = `${Math.round(32 * s)}px sans-serif`;
        ctx.fillText(layer.text || "", layer.x * s, layer.y * s + 32 * s);
      } else {
        ctx.fillStyle = "rgba(150,150,160,.18)";
        ctx.fillRect(layer.x * s, layer.y * s, layer.width * s, layer.height * s);
      }
      if (activeId === layer.id) {
        ctx.strokeStyle = "#a13a2b";
        ctx.lineWidth = 2;
        ctx.strokeRect(layer.x * s, layer.y * s, layer.width * s, layer.height * s);
      }
      ctx.restore();
    }
  }, [doc, activeId, stageH, tick, ensureImage]);

  function pointOf(evt: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = evt.currentTarget;
    const rect = canvas.getBoundingClientRect();
    if (!doc) return { x: 0, y: 0 };
    return {
      x: ((evt.clientX - rect.left) / rect.width) * doc.width,
      y: ((evt.clientY - rect.top) / rect.height) * doc.height,
    };
  }

  function onDown(evt: React.PointerEvent<HTMLCanvasElement>) {
    if (!doc) return;
    const p = pointOf(evt);
    const hit = [...doc.layers].sort((a, b) => b.z - a.z).find(
      (l) => p.x >= l.x && p.x <= l.x + l.width && p.y >= l.y && p.y <= l.y + l.height,
    );
    if (!hit) return;
    setActiveId(hit.id);
    drag.current = { id: hit.id, dx: p.x - hit.x, dy: p.y - hit.y };
    evt.currentTarget.setPointerCapture(evt.pointerId);
  }

  function onMove(evt: React.PointerEvent<HTMLCanvasElement>) {
    if (!drag.current || !doc) return;
    const p = pointOf(evt);
    const id = drag.current.id;
    const dx = drag.current.dx;
    const dy = drag.current.dy;
    setDoc((prev) =>
      prev
        ? {
            ...prev,
            layers: prev.layers.map((l) => (l.id === id ? { ...l, x: Math.round(p.x - dx), y: Math.round(p.y - dy) } : l)),
          }
        : prev,
    );
  }

  function onUp() {
    drag.current = null;
  }

  function createCanvas() {
    setDoc(newDoc(cw || 1080, ch || 1920, fps || 24));
    setActiveId(null);
    setSaved(null);
    toast("新建画布");
  }

  function addLayer() {
    if (!doc || !picked) {
      toast("先新建画布，再在上面选一张图", true);
      return;
    }
    const iw = picked.width || doc.width;
    const ih = picked.height || doc.height;
    const fit = Math.min(doc.width / iw, doc.height / ih);
    const w = Math.round(iw * fit);
    const h = Math.round(ih * fit);
    const z = doc.layers.length ? Math.max(...doc.layers.map((l) => l.z)) + 1 : 0;
    const layer: CanvasLayer = {
      id: `layer-${Date.now().toString(36)}`,
      kind: "image",
      name: picked.note || picked.id,
      assetId: picked.id,
      x: Math.round((doc.width - w) / 2),
      y: Math.round((doc.height - h) / 2),
      width: w,
      height: h,
      z,
      opacity: 1,
      durationSec: layerDur,
      actionId: layerAction,
    };
    setDoc({ ...doc, layers: [...doc.layers, layer], updatedAt: new Date().toISOString() });
    setActiveId(layer.id);
  }

  function deleteLayer() {
    if (!doc || !activeId) return;
    setDoc({ ...doc, layers: doc.layers.filter((l) => l.id !== activeId) });
    setActiveId(null);
  }

  async function save() {
    if (!doc) return;
    try {
      const res = await api<{ entry: GalleryEntry; issues: unknown[] }>("/canvas", {
        method: "POST",
        body: JSON.stringify({ canvas: doc, note: doc.id }),
      });
      setSaved(res.entry);
      toast(`画布已保存：${res.entry.id}（${fmtBytes(res.entry.bytes)}）`);
    } catch (e) {
      toast((e as Error).message, true);
    }
  }

  function toTimeline() {
    if (!doc || !doc.layers.length) {
      toast("画布没有图层", true);
      return;
    }
    const timeline: Timeline = canvasToTimeline(doc);
    try {
      sessionStorage.setItem("mf:timeline", JSON.stringify(timeline));
    } catch {
      /* 忽略隐私模式下的写入失败 */
    }
    toast(`已从画布生成 ${timeline.shots.length} 个镜头`);
    router.push("/timeline");
  }

  const layers = doc ? [...doc.layers].sort((a, b) => b.z - a.z) : [];

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <h1>画布</h1>
          <p className="desc">图层按 z 叠放，拖动改位置；保存后是一条 canvas 资产，也能直接编译成时间轴。</p>
        </div>
        <span className="spacer" />
        {saved && (
          <span className="hint">
            已存 <span className="chip">{saved.id}</span>
          </span>
        )}
      </div>

      <div className="cols" style={{ marginTop: 16 }}>
        <div className="stack">
          <div className="panel">
            <div className="row">
              <label className="f">
                画布宽
                <input type="number" value={cw} onChange={(e) => setCw(Number(e.target.value))} />
              </label>
              <label className="f">
                画布高
                <input type="number" value={ch} onChange={(e) => setCh(Number(e.target.value))} />
              </label>
              <label className="f">
                fps
                <input type="number" value={fps} onChange={(e) => setFps(Number(e.target.value))} />
              </label>
              <button onClick={createCanvas}>新建画布</button>
              <button onClick={addLayer} disabled={!doc || !picked}>
                加入选中图
              </button>
              <button className="primary" onClick={() => void save()} disabled={!doc}>
                保存画布
              </button>
              <button onClick={toTimeline} disabled={!doc}>
                生成时间轴
              </button>
            </div>
          </div>

          <div className="panel">
            <div className="stagewrap">
              <canvas
                ref={canvasRef}
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onPointerCancel={onUp}
              />
            </div>
            <div className="hint" style={{ marginTop: 8 }}>
              在画布上拖动图层可改位置；点右侧列表选中图层。{doc ? ` 当前 ${doc.width}×${doc.height} @ ${doc.fps}fps` : ""}
            </div>
          </div>

          <div className="panel">
            <h3>选图（画廊图片资产）</h3>
            {assets.length === 0 ? (
              <span className="hint">还没有图片资产，先去画廊上传或跑一次工具。</span>
            ) : (
              <div className="pickgrid">
                {assets.map((a) => (
                  <button
                    key={a.id}
                    className={picked?.id === a.id ? "on" : ""}
                    onClick={() => setPicked(a)}
                    title={`${a.id} · ${a.note || a.mime}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={assetUrl(a.id)} alt={a.id} />
                  </button>
                ))}
              </div>
            )}
            {picked && (
              <div className="hint" style={{ marginTop: 8 }}>
                已选 <span className="chip">{picked.id}</span> {picked.width && picked.height ? `${picked.width}×${picked.height}` : picked.mime}
              </div>
            )}
          </div>
        </div>

        <div className="stack">
          <div className="panel">
            <h3>图层</h3>
            <div className="list" style={{ maxHeight: 360 }}>
              {layers.length === 0 ? (
                <span className="hint">画布是空的：先在下面选一张图，再点「加入选中图」。</span>
              ) : (
                layers.map((l) => (
                  <div
                    key={l.id}
                    className={`item${activeId === l.id ? " on" : ""}`}
                    onClick={() => setActiveId(l.id)}
                    style={{ cursor: "pointer" }}
                  >
                    <span className="chip">z{l.z}</span>
                    <div className="grow">
                      {l.name || l.id} · {l.kind}
                    </div>
                    <span className="hint">
                      {l.x},{l.y}
                    </span>
                  </div>
                ))
              )}
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <label className="f">
                时长(秒)
                <input type="number" step={0.5} value={layerDur} onChange={(e) => setLayerDur(Number(e.target.value))} />
              </label>
              <label className="f">
                动作
                <select value={layerAction} onChange={(e) => setLayerAction(e.target.value)}>
                  {ACTIONS.map((a) => (
                    <option key={a}>{a}</option>
                  ))}
                </select>
              </label>
              <button onClick={deleteLayer} disabled={!activeId}>
                删除选中层
              </button>
            </div>
          </div>
        </div>
      </div>
      {toastView}
    </section>
  );
}
