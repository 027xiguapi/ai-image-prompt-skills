"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Blend,
  Brush,
  Download,
  Eraser,
  Eye,
  FileImage,
  Layers,
  Lock,
  Maximize,
  Redo2,
  ScanSearch,
  Undo2,
} from "lucide-react";
import { fmtBytes } from "@/lib/api";
import { useToast } from "@/components/Toast";
import {
  autoShift,
  buildPsd,
  colorDelta,
  composite,
  detectMask,
  estimateColor,
  makeCtx,
  stampMask,
  type ColorParams,
  type DetectParams,
  type RGB,
} from "./engine";

/**
 * 无损改图：把 AI 处理过的那张按像素差异贴回原图，其余像素原样保留。
 *
 * 完整流程：自动平移对齐 → 估算整体偏色 → 识别差异生成蒙版 → 画笔微调 → 导出。
 * 全部在浏览器里跑，图片不上传。对齐与校色算法参考 lossless-retouch 的离线实现。
 */

type Slot = 0 | 1;

type Loaded = {
  url: string;
  name: string;
  w: number;
  h: number;
  bytes: number;
};

type Gesture = {
  id: number;
  x: number;
  y: number;
  pan: boolean;
  old: Uint8Array | null;
  changed: boolean;
};

const MAX_PIXELS = 24_000_000;
const MAX_BYTES = 40 * 1024 * 1024;
const MAX_PSD_PIXELS = 12_000_000;

const DEFAULT_DETECT: DetectParams = { threshold: 24, expand: 0, feather: 0 };
const DEFAULT_COLOR: ColorParams = { auto: true, strength: 100, r: 0, g: 0, b: 0 };

export function LosslessView() {
  const { toast, toastView } = useToast();

  const [src, setSrc] = useState<[Loaded | null, Loaded | null]>([null, null]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("等待两张图");
  const [mode, setMode] = useState<"paint" | "restore">("paint");
  const [showMask, setShowMask] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [overlay, setOverlay] = useState(0);
  const [offset, setOffset] = useState<[number, number]>([0, 0]);
  const [coverage, setCoverage] = useState(0);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [dims, setDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [detect, setDetect] = useState<DetectParams>(DEFAULT_DETECT);
  const [colorP, setColorP] = useState<ColorParams>(DEFAULT_COLOR);
  const [brushSize, setBrushSize] = useState(90);
  const [brushSoft, setBrushSoft] = useState(50);
  const [active, setActive] = useState<Slot>(0);
  const [drag, setDrag] = useState<Slot | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<HTMLCanvasElement | null>(null);
  const origRef = useRef<HTMLCanvasElement | null>(null);
  const brushRef = useRef<HTMLDivElement | null>(null);
  const inputs = useRef<[HTMLInputElement | null, HTMLInputElement | null]>([null, null]);

  const eng = useRef({
    W: 0,
    H: 0,
    A: null as ImageData | null,
    B: null as ImageData | null,
    out: null as ImageData | null,
    mask: null as Uint8Array | null,
    autoMask: null as Uint8Array | null,
    bitmaps: [null, null] as [ImageBitmap | null, ImageBitmap | null],
    urls: [null, null] as [string | null, string | null],
    dx: 0,
    dy: 0,
    delta: [0, 0, 0] as RGB,
    undo: [] as Uint8Array[],
    redo: [] as Uint8Array[],
    scale: 1,
    px: 0,
    py: 0,
    gesture: null as Gesture | null,
    scratch: null as HTMLCanvasElement | null,
    sctx: null as CanvasRenderingContext2D | null,
    vctx: null as CanvasRenderingContext2D | null,
    detectKey: "",
    raf: 0,
  });

  // 事件回调里要读最新参数，状态异步更新拿不到，这里做一份同步镜像
  const ui = useRef({ mode, showMask, overlay, comparing, brushSize, brushSoft, detect, colorP, ready, busy, space: false });
  ui.current = { mode, showMask, overlay, comparing, brushSize, brushSoft, detect, colorP, ready, busy, space: ui.current.space };

  const lastPointer = useRef<[number, number]>([-1, -1]);
  const busyRef = useRef(false);

  /* ---------------- 画布与视图 ---------------- */
  const applyTransform = useCallback(() => {
    const s = eng.current;
    const t = `translate(${s.px}px, ${s.py}px) scale(${s.scale})`;
    if (viewRef.current) viewRef.current.style.transform = t;
    if (origRef.current) origRef.current.style.transform = t;
  }, []);

  const activateView = useCallback(() => {
    const view = viewRef.current;
    const orig = origRef.current;
    if (!view || !orig) return;
    const u = ui.current;
    const showOrig = u.ready && (u.comparing || u.overlay > 0);
    view.style.visibility = u.ready ? "visible" : "hidden";
    orig.style.visibility = showOrig ? "visible" : "hidden";
    orig.style.opacity = u.comparing ? "1" : String(u.overlay / 100);
  }, []);

  const updateCursor = useCallback((x: number, y: number) => {
    const el = brushRef.current;
    if (!el) return;
    const s = eng.current;
    const u = ui.current;
    const d = u.brushSize * s.scale;
    const hide = !u.ready || u.space || u.comparing || s.gesture?.pan || x < 0 || y < 0;
    el.style.display = hide ? "none" : "block";
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.width = `${d}px`;
    el.style.height = `${d}px`;
  }, []);

  const fitView = useCallback(() => {
    const s = eng.current;
    const stage = stageRef.current;
    if (!s.W || !s.H || !stage) return;
    const cw = stage.clientWidth;
    const ch = stage.clientHeight;
    s.scale = Math.max(0.001, Math.min((cw - 24) / s.W, (ch - 24) / s.H, 1));
    s.px = (cw - s.W * s.scale) / 2;
    s.py = (ch - s.H * s.scale) / 2;
    applyTransform();
    updateCursor(lastPointer.current[0], lastPointer.current[1]);
  }, [applyTransform, updateCursor]);

  /* ---------------- 合成与统计 ---------------- */
  const countCoverage = useCallback(() => {
    const s = eng.current;
    if (!s.mask) return;
    let n = 0;
    const m = s.mask;
    for (let i = 0; i < m.length; i++) if (m[i] > 127) n++;
    setCoverage(n / (s.W * s.H));
  }, []);

  const renderRect = useCallback((x: number, y: number, w: number, h: number) => {
    const s = eng.current;
    const ctx = s.vctx;
    if (!s.A || !s.B || !s.out || !s.mask || !ctx || !w || !h) return;
    composite(s.out, s.A, s.B, s.mask, s.W, s.H, s.dx, s.dy, colorDelta(ui.current.colorP, s.delta), ui.current.showMask, x, y, w, h);
    ctx.putImageData(s.out, 0, 0, x, y, w, h);
  }, []);

  const renderAll = useCallback(() => {
    const s = eng.current;
    renderRect(0, 0, s.W, s.H);
    countCoverage();
  }, [renderRect, countCoverage]);

  const scheduleRender = useCallback(() => {
    const s = eng.current;
    if (s.raf) return;
    s.raf = window.requestAnimationFrame(() => {
      s.raf = 0;
      renderAll();
    });
  }, [renderAll]);

  const syncControls = useCallback(() => {
    const s = eng.current;
    setCanUndo(s.undo.length > 0);
    setCanRedo(s.redo.length > 0);
  }, []);

  const pushUndo = useCallback(
    (old: Uint8Array) => {
      const s = eng.current;
      s.redo.length = 0;
      s.undo.push(old);
      const limit = Math.max(2, Math.min(24, Math.floor((96 * 1024 * 1024) / (s.W * s.H))));
      while (s.undo.length > limit) s.undo.shift();
      syncControls();
    },
    [syncControls],
  );

  const updateMask = useCallback(
    (next: Uint8Array, old?: Uint8Array) => {
      const s = eng.current;
      pushUndo(old ?? (s.mask ? s.mask.slice() : new Uint8Array(s.W * s.H)));
      s.mask = next;
      renderAll();
    },
    [pushUndo, renderAll],
  );

  const history = useCallback(
    (from: Uint8Array[], to: Uint8Array[]) => {
      const s = eng.current;
      if (!ui.current.ready || busyRef.current || s.gesture || !from.length || !s.mask) return;
      to.push(s.mask.slice());
      s.mask = from.pop() as Uint8Array;
      syncControls();
      renderAll();
    },
    [renderAll, syncControls],
  );

  /* ---------------- 对齐与识别 ---------------- */
  const drawAligned = useCallback(() => {
    const s = eng.current;
    const bmp = s.bitmaps[1];
    if (!s.sctx || !bmp) return;
    s.sctx.clearRect(0, 0, s.W, s.H);
    s.sctx.drawImage(bmp, s.dx, s.dy, s.W, s.H);
    s.B = s.sctx.getImageData(0, 0, s.W, s.H);
  }, []);

  const applyDetect = useCallback(
    (record: boolean) => {
      const s = eng.current;
      if (!s.A || !s.B) return;
      const p = ui.current.detect;
      const next = detectMask(s.A, s.B, s.W, s.H, s.dx, s.dy, p, colorDelta(ui.current.colorP, s.delta));
      s.detectKey = `${p.threshold}|${p.expand}|${p.feather}|${s.dx}|${s.dy}`;
      if (record && s.mask) pushUndo(s.mask.slice());
      s.mask = next;
      s.autoMask = next.slice();
      renderAll();
    },
    [pushUndo, renderAll],
  );

  const base = useCallback(
    (originalFit: boolean) => {
      const s = eng.current;
      const a = s.bitmaps[0];
      const b = s.bitmaps[1];
      setReady(false);
      ui.current.ready = false;
      if (!a || !b) {
        setStatus("等待两张图");
        syncControls();
        return;
      }
      s.W = a.width;
      s.H = a.height;
      if (s.W * s.H > MAX_PIXELS || s.W > 12000 || s.H > 12000) {
        throw new Error("图片过大：原图请缩到 2400 万像素以内，单边不超过 12000 像素");
      }
      const view = viewRef.current;
      const orig = origRef.current;
      if (!view || !orig) return;
      view.width = s.W;
      view.height = s.H;
      orig.width = s.W;
      orig.height = s.H;
      if (!s.scratch) s.scratch = document.createElement("canvas");
      s.scratch.width = s.W;
      s.scratch.height = s.H;
      s.sctx = makeCtx(s.scratch);
      s.vctx = makeCtx(view);

      s.vctx.clearRect(0, 0, s.W, s.H);
      s.vctx.drawImage(a, 0, 0);
      s.A = s.vctx.getImageData(0, 0, s.W, s.H);
      s.out = s.vctx.createImageData(s.W, s.H);
      const octx = makeCtx(orig);
      octx.clearRect(0, 0, s.W, s.H);
      octx.drawImage(a, 0, 0);

      s.undo.length = 0;
      s.redo.length = 0;
      s.delta = [0, 0, 0];
      s.mask = new Uint8Array(s.W * s.H);

      const [dx, dy] = autoShift(a, b, s.W, s.H, s.A, s.sctx);
      s.dx = dx;
      s.dy = dy;
      drawAligned();
      const est = s.B ? estimateColor(s.A, s.B, s.mask, s.W, s.H, false) : null;
      if (est) s.delta = est;

      setDims({ w: s.W, h: s.H });
      setOffset([dx, dy]);
      setReady(true);
      ui.current.ready = true;
      applyDetect(false);
      activateView();
      if (originalFit) fitView();
      syncControls();

      const bmp = s.bitmaps[1];
      const stretched = bmp ? Math.abs(bmp.width / bmp.height / (s.W / s.H) - 1) > 0.008 : false;
      setStatus(
        stretched
          ? "已识别改动（AI 图宽高比不同，已拉伸到原图尺寸）"
          : dx || dy
            ? `已自动对齐 ${dx > 0 ? "+" : ""}${dx} / ${dy > 0 ? "+" : ""}${dy} px，可用画笔微调`
            : "已识别改动，可用画笔微调",
      );
    },
    [applyDetect, activateView, drawAligned, fitView, syncControls],
  );

  const run = useCallback(
    async (label: string, fn: () => void) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      setStatus(label);
      await new Promise((r) => setTimeout(r, 30));
      try {
        fn();
      } catch (e) {
        setStatus((e as Error).message || "处理失败");
        toast((e as Error).message || "处理失败", true);
      } finally {
        busyRef.current = false;
        setBusy(false);
        syncControls();
      }
    },
    [syncControls, toast],
  );

  /* ---------------- 载入 ---------------- */
  const load = useCallback(
    async (slot: Slot, file: File | undefined | null) => {
      if (!file) return;
      if (!file.type.startsWith("image/")) {
        toast(`${file.name || "这个文件"} 不是图片`, true);
        return;
      }
      if (file.size > MAX_BYTES) {
        toast(`${file.name} 超过 ${fmtBytes(MAX_BYTES)}，先压一下再来`, true);
        return;
      }
      try {
        const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
        const s = eng.current;
        s.bitmaps[slot]?.close();
        s.bitmaps[slot] = bitmap;
        if (s.urls[slot]) URL.revokeObjectURL(s.urls[slot] as string);
        const url = URL.createObjectURL(file);
        s.urls[slot] = url;
        setSrc((prev) => {
          const next: [Loaded | null, Loaded | null] = [prev[0], prev[1]];
          next[slot] = {
            url,
            name: file.name || "粘贴的图片",
            w: bitmap.width,
            h: bitmap.height,
            bytes: file.size,
          };
          return next;
        });
        if (s.bitmaps[0] && s.bitmaps[1]) {
          await run("正在对齐、校色、识别…", () => base(true));
        } else {
          setStatus("已载入一张，等待另一张");
          setActive(slot === 0 ? 1 : 0);
        }
      } catch {
        toast("读不出这张图，试试 PNG / JPEG / WebP", true);
      }
    },
    [base, run, toast],
  );

  const pick = (slot: Slot) => {
    setActive(slot);
    inputs.current[slot]?.click();
  };

  const swap = () =>
    void run("正在交换并重新识别…", () => {
      const s = eng.current;
      s.bitmaps = [s.bitmaps[1], s.bitmaps[0]];
      s.urls = [s.urls[1], s.urls[0]];
      setSrc((prev): [Loaded | null, Loaded | null] => [prev[1], prev[0]]);
      base(true);
    });

  /* ---------------- 画笔 ---------------- */
  const stampAt = useCallback(
    (cx: number, cy: number) => {
      const s = eng.current;
      const u = ui.current;
      if (!s.mask) return;
      const r = u.brushSize / 2;
      const changed = stampMask(s.mask, s.W, s.H, s.dx, s.dy, cx, cy, r, u.brushSoft / 100, u.mode === "restore");
      if (changed && s.gesture) s.gesture.changed = true;
      const x0 = Math.max(0, Math.floor(cx - r));
      const x1 = Math.min(s.W, Math.ceil(cx + r));
      const y0 = Math.max(0, Math.floor(cy - r));
      const y1 = Math.min(s.H, Math.ceil(cy + r));
      if (x1 > x0 && y1 > y0) renderRect(x0, y0, x1 - x0, y1 - y0);
    },
    [renderRect],
  );

  const toImage = (clientX: number, clientY: number) => {
    const stage = stageRef.current;
    const s = eng.current;
    if (!stage) return { x: 0, y: 0, ix: 0, iy: 0 };
    const rect = stage.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    return { x, y, ix: (x - s.px) / s.scale, iy: (y - s.py) / s.scale };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = eng.current;
    const u = ui.current;
    if (!u.ready || u.busy || s.gesture || (e.button !== 0 && e.button !== 1)) return;
    e.preventDefault();
    stageRef.current?.focus({ preventScroll: true });
    const { x, y, ix, iy } = toImage(e.clientX, e.clientY);
    const pan = u.space || e.button === 1;
    if (!pan && u.comparing) return;
    stageRef.current?.setPointerCapture(e.pointerId);
    s.gesture = { id: e.pointerId, x, y, pan, old: pan ? null : s.mask ? s.mask.slice() : null, changed: false };
    if (!pan) stampAt(ix, iy);
    updateCursor(x, y);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = eng.current;
    const u = ui.current;
    if (!u.ready || u.busy) return;
    const { x, y, ix, iy } = toImage(e.clientX, e.clientY);
    lastPointer.current = [x, y];
    updateCursor(x, y);
    const g = s.gesture;
    if (!g || g.id !== e.pointerId) return;
    if (g.pan) {
      s.px += x - g.x;
      s.py += y - g.y;
      applyTransform();
    } else {
      const ax = (g.x - s.px) / s.scale;
      const ay = (g.y - s.py) / s.scale;
      const steps = Math.min(1200, Math.ceil(Math.hypot(ix - ax, iy - ay) / Math.max(1, u.brushSize / 6)));
      for (let i = 1; i <= steps; i++) stampAt(ax + ((ix - ax) * i) / steps, ay + ((iy - ay) * i) / steps);
    }
    g.x = x;
    g.y = y;
  };

  const endStroke = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = eng.current;
    const g = s.gesture;
    if (!g || g.id !== e.pointerId) return;
    const old = g.old;
    const changed = g.changed;
    s.gesture = null;
    if (changed && old) {
      pushUndo(old);
      countCoverage();
    }
  };

  /* ---------------- 导出 ---------------- */
  const fileName = (ext: string) => {
    const baseName = (src[0]?.name || "原图").replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|\s]+/g, "-").slice(0, 48);
    return `${baseName || "原图"}-${ext}`;
  };

  const saveBlob = (blob: Blob | null, filename: string) => {
    if (!blob) {
      setStatus("导出失败");
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  };

  const cleanComposite = () => {
    const s = eng.current;
    if (!s.A || !s.B || !s.mask) return null;
    const canvas = document.createElement("canvas");
    canvas.width = s.W;
    canvas.height = s.H;
    const ctx = makeCtx(canvas);
    const out = ctx.createImageData(s.W, s.H);
    composite(out, s.A, s.B, s.mask, s.W, s.H, s.dx, s.dy, colorDelta(ui.current.colorP, s.delta), false);
    ctx.putImageData(out, 0, 0);
    return { canvas, out };
  };

  const exportPng = () => {
    const clean = cleanComposite();
    if (!clean) return;
    clean.canvas.toBlob((b) => saveBlob(b, fileName("合成.png")), "image/png");
    setStatus("已导出 PNG（改动区外为原图像素）");
  };

  const exportMask = () => {
    const s = eng.current;
    if (!s.mask) return;
    const canvas = document.createElement("canvas");
    canvas.width = s.W;
    canvas.height = s.H;
    const ctx = makeCtx(canvas);
    const d = ctx.createImageData(s.W, s.H);
    for (let p = 0; p < s.W * s.H; p++) {
      const x = p % s.W;
      const y = Math.floor(p / s.W);
      const inside = x >= s.dx && y >= s.dy && x < s.dx + s.W && y < s.dy + s.H;
      const v = inside ? s.mask[p] : 0;
      const k = p * 4;
      d.data[k] = v;
      d.data[k + 1] = v;
      d.data[k + 2] = v;
      d.data[k + 3] = 255;
    }
    ctx.putImageData(d, 0, 0);
    canvas.toBlob((b) => saveBlob(b, fileName("蒙版.png")), "image/png");
  };

  const exportPsd = () =>
    void run("正在生成分层 PSD…", () => {
      const s = eng.current;
      if (!s.A || !s.B || !s.mask) return;
      if (s.W * s.H > MAX_PSD_PIXELS) throw new Error("PSD 导出上限 1200 万像素，可先导出 PNG");
      const clean = cleanComposite();
      if (!clean) return;
      saveBlob(buildPsd(s.W, s.H, s.A, s.B, clean.out, s.mask, colorDelta(ui.current.colorP, s.delta), s.dx, s.dy), fileName("分层.psd"));
      setStatus("已生成 PSD：原图 / AI 图（带蒙版）/ 合成");
    });

  /* ---------------- 副作用 ---------------- */
  // ready 之后舞台才有尺寸，这里补一次适配
  useEffect(() => {
    if (!ready) return;
    fitView();
    renderAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  useEffect(() => {
    activateView();
  }, [activateView, comparing, overlay, ready]);

  // 阈值 / 外扩 / 羽化变化时重新识别（防抖，拖滑块不会卡）
  useEffect(() => {
    if (!ready) return;
    const s = eng.current;
    const key = `${detect.threshold}|${detect.expand}|${detect.feather}|${s.dx}|${s.dy}`;
    if (key === s.detectKey) return;
    const t = window.setTimeout(() => {
      applyDetect(false);
      setStatus("已按新阈值重新识别");
    }, 160);
    return () => window.clearTimeout(t);
  }, [detect, ready, applyDetect]);

  // 校色参数只影响合成，重绘即可
  useEffect(() => {
    if (ready) scheduleRender();
  }, [colorP, ready, scheduleRender]);

  useEffect(() => {
    if (ready) renderAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showMask]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !ready) return;
    const ro = new ResizeObserver(() => {
      if (!eng.current.gesture) fitView();
    });
    ro.observe(stage);
    return () => ro.disconnect();
  }, [ready, fitView]);

  // Ctrl + 滚轮缩放：React 的 wheel 是 passive 监听，必须挂原生非 passive 才能 preventDefault
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !ready) return;
    const onWheel = (e: WheelEvent) => {
      const s = eng.current;
      if (!e.ctrlKey || s.gesture) return;
      e.preventDefault();
      const rect = stage.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const next = Math.min(12, Math.max(0.001, s.scale * Math.exp(-e.deltaY * 0.002)));
      s.px = x - ((x - s.px) * next) / s.scale;
      s.py = y - ((y - s.py) * next) / s.scale;
      s.scale = next;
      applyTransform();
      updateCursor(x, y);
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [ready, applyTransform, updateCursor]);

  // 快捷键：空格平移、1 对比、X 切画笔、[ ] 改直径、Ctrl+Z/Y 撤销重做
  useEffect(() => {
    if (!ready) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (e.altKey || busyRef.current || target?.matches("input,textarea,select")) return;
      if (e.code === "Space" && !target?.matches("button")) {
        ui.current.space = true;
        e.preventDefault();
        if (brushRef.current) brushRef.current.style.display = "none";
      }
      if (e.key === "1") setComparing(true);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) history(eng.current.redo, eng.current.undo);
        else history(eng.current.undo, eng.current.redo);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        history(eng.current.redo, eng.current.undo);
      }
      if (!e.ctrlKey && !e.metaKey && !e.repeat && !eng.current.gesture) {
        const k = e.key.toLowerCase();
        if (k === "x") setMode((m) => (m === "paint" ? "restore" : "paint"));
        if (k === "[" || k === "]") setBrushSize((v) => Math.min(600, Math.max(2, v + (k === "[" ? -10 : 10))));
        if (k === "c" && eng.current.autoMask) updateMask(eng.current.autoMask.slice());
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") ui.current.space = false;
      if (e.key === "1") setComparing(false);
    };
    const onBlur = () => {
      ui.current.space = false;
      setComparing(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [ready, history, updateMask]);

  // 粘贴：贴到当前选中的那张
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith("image/"));
      if (!file) return;
      e.preventDefault();
      void load(active, file);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [active, load]);

  useEffect(
    () => () => {
      const s = eng.current;
      s.bitmaps.forEach((b) => b?.close());
      s.urls.forEach((u) => u && URL.revokeObjectURL(u));
      if (s.raf) cancelAnimationFrame(s.raf);
    },
    [],
  );

  /* ---------------- 交互封装 ---------------- */
  const offsetBy = (x: number, y: number) => {
    const s = eng.current;
    if (!s.A) return;
    s.dx = Math.min(s.W - 1, Math.max(1 - s.W, x));
    s.dy = Math.min(s.H - 1, Math.max(1 - s.H, y));
    setOffset([s.dx, s.dy]);
    drawAligned();
    applyDetect(false);
  };

  const nudge = (x: number, y: number, big: boolean) => {
    const s = eng.current;
    const step = big ? 10 : 1;
    offsetBy(s.dx + x * step, s.dy + y * step);
  };

  const autoAlign = () =>
    void run("正在自动对齐…", () => {
      const s = eng.current;
      if (!s.A || !s.bitmaps[0] || !s.bitmaps[1] || !s.sctx) return;
      const [dx, dy] = autoShift(s.bitmaps[0], s.bitmaps[1], s.W, s.H, s.A, s.sctx);
      offsetBy(dx, dy);
      setStatus(`已自动平移 X ${dx} / Y ${dy}`);
    });

  const recolor = () =>
    void run("正在按未修改区域估算偏色…", () => {
      const s = eng.current;
      if (!s.A || !s.B || !s.mask) return;
      const est = estimateColor(s.A, s.B, s.mask, s.W, s.H, true);
      if (!est) {
        setStatus("没找到足够的未修改区域，改用整图估算");
        return;
      }
      s.delta = est;
      applyDetect(false);
      setStatus(`已校色：R ${est[0]} / G ${est[1]} / B ${est[2]}`);
    });

  const clearMask = () => {
    const s = eng.current;
    if (!s.mask) return;
    updateMask(new Uint8Array(s.W * s.H));
    setStatus("已清空蒙版，可以手动涂回要用的区域");
  };

  const resetAll = () => {
    const s = eng.current;
    s.bitmaps.forEach((b) => b?.close());
    s.urls.forEach((u) => u && URL.revokeObjectURL(u));
    s.bitmaps = [null, null];
    s.urls = [null, null];
    s.A = s.B = s.out = null;
    s.mask = null;
    s.undo.length = 0;
    s.redo.length = 0;
    s.detectKey = "";
    setSrc([null, null]);
    setReady(false);
    setStatus("等待两张图");
    setCoverage(0);
    setOffset([0, 0]);
    setDetect(DEFAULT_DETECT);
    setColorP(DEFAULT_COLOR);
    setActive(0);
  };

  const fileInputs = (
    <>
      {[0, 1].map((i) => (
        <input
          key={i}
          ref={(el) => {
            inputs.current[i as Slot] = el;
          }}
          type="file"
          accept="image/*"
          style={{ display: "none" }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void load(i as Slot, file);
          }}
        />
      ))}
    </>
  );

  const dropProps = (slot: Slot) => ({
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      setDrag(slot);
    },
    onDragLeave: () => setDrag((d) => (d === slot ? null : d)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDrag(null);
      void load(slot, e.dataTransfer.files?.[0]);
    },
  });

  /* ---------------- 未就绪：大卡片入口 ---------------- */
  const slotCard = (slot: Slot, num: string, title: string, desc: string) => {
    const item = src[slot];
    return (
      <div
        className={`llcard${drag === slot ? " drag" : ""}${item ? " has" : ""}${active === slot ? " active" : ""}`}
        role="button"
        tabIndex={0}
        aria-label={`${title}：点击、拖入或粘贴`}
        onClick={() => pick(slot)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            pick(slot);
          }
        }}
        {...dropProps(slot)}
      >
        <span className="llnum">{num}</span>
        <b className="lltitle">{title}</b>
        {item ? (
          <>
            <span className="llthumb">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={item.url} alt={title} />
            </span>
            <span className="llmeta">
              {item.w}×{item.h} · {fmtBytes(item.bytes)}
            </span>
          </>
        ) : (
          <span className="lldesc">{desc}</span>
        )}
        <span className="llpick">{item ? "换一张" : "点击、拖入或粘贴"}</span>
      </div>
    );
  };

  const slider = (
    label: string,
    value: number,
    min: number,
    max: number,
    onChange: (v: number) => void,
    unit = "",
  ) => (
    <label className="llslider">
      <span className="lbl">
        {label}
        <b className="val">
          {value}
          {unit}
        </b>
      </span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );

  const modeBtn = (key: "paint" | "restore", label: string, Icon: typeof Brush) => (
    <button
      type="button"
      className={mode === key ? "on" : ""}
      aria-pressed={mode === key}
      onClick={() => setMode(key)}
      title={key === "paint" ? "把 AI 图涂回原图（X 切换）" : "擦掉蒙版，恢复原图像素（X 切换）"}
    >
      <Icon size={14} /> {label}
    </button>
  );

  return (
    <section className="llpage">
      {!ready && (
        <>
          <div className="llhero">
            <span className="llhero-icon">
              <Blend size={26} strokeWidth={1.7} />
            </span>
            <h1>无损改图</h1>
            <p>只把 AI 改过的地方贴回原图，其余像素原样保留</p>
          </div>
          <div className="llgrid">
            {slotCard(0, "01", "原图", "要保留画质的那张")}
            <span className="llplus" aria-hidden="true">
              +
            </span>
            {slotCard(1, "02", "修改后的图", "AI 处理过的那张")}
          </div>
          <p className="llnote">
            <Lock size={13} strokeWidth={1.8} />
            图片只在你的浏览器里处理，不会上传
          </p>
          <p className="llcaps">自动对齐 · 自动校色 · 画笔修蒙版 · 导出 PNG 与分层 PSD</p>
        </>
      )}

      <div className={ready ? "" : "llhide"}>
        <div className="lltop">
          {([0, 1] as Slot[]).map((slot) => {
            const item = src[slot];
            return (
              <button
                key={slot}
                type="button"
                className={`llmini${active === slot ? " on" : ""}`}
                onClick={() => pick(slot)}
                title="点击换一张"
                {...dropProps(slot)}
              >
                {item ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img src={item.url} alt={item.name} />
                ) : (
                  <span className="llminiph" />
                )}
                <span className="llminitxt">
                  <b>{slot === 0 ? "原图" : "AI 图"}</b>
                  <small>{item ? `${item.w}×${item.h}` : "待载入"}</small>
                </span>
              </button>
            );
          })}
          <button type="button" className="llswap" onClick={swap} title="交换原图与修改图">
            <ArrowLeftRight size={15} />
          </button>
          <span className="spacer" />
          <span className="llstatus">
            {status}
            {dims.w ? ` · ${dims.w} × ${dims.h} px` : ""}
          </span>
        </div>

        <div className="llbar">
          {modeBtn("paint", "修改", Brush)}
          {modeBtn("restore", "还原", Eraser)}
          <span className="llsep" />
          <button type="button" onClick={() => history(eng.current.undo, eng.current.redo)} disabled={!canUndo || busy}>
            <Undo2 size={14} /> 撤销
          </button>
          <button type="button" onClick={() => history(eng.current.redo, eng.current.undo)} disabled={!canRedo || busy}>
            <Redo2 size={14} /> 重做
          </button>
          <button type="button" onClick={fitView} disabled={busy}>
            <Maximize size={14} /> 适合窗口
          </button>
          <button
            type="button"
            className={comparing ? "on" : ""}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              setComparing(true);
            }}
            onPointerUp={() => setComparing(false)}
            onPointerCancel={() => setComparing(false)}
            onLostPointerCapture={() => setComparing(false)}
            title="按住查看原图（快捷键 1）"
          >
            <Eye size={14} /> 按住对比
          </button>
          <button type="button" className={showMask ? "on" : ""} aria-pressed={showMask} onClick={() => setShowMask((v) => !v)}>
            <Layers size={14} /> 显示蒙版
          </button>
          <span className="spacer" />
          <button type="button" className="primary" onClick={exportPng} disabled={busy}>
            <Download size={14} /> 下载 PNG
          </button>
          <button type="button" onClick={exportPsd} disabled={busy}>
            <FileImage size={14} /> 分层 PSD
          </button>
          <button type="button" onClick={exportMask} disabled={busy}>
            蒙版 PNG
          </button>
        </div>

        <div className="lleditor">
          <div
            className="llstagewrap"
            ref={stageRef}
            tabIndex={0}
            aria-label="改图画布"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endStroke}
            onPointerCancel={endStroke}
            onLostPointerCapture={endStroke}
            onPointerLeave={() => {
              if (brushRef.current) brushRef.current.style.display = "none";
            }}
          >
            <canvas ref={viewRef} className="llcanvas" />
            <canvas ref={origRef} className="llcanvas lloverlay" />
            <div ref={brushRef} className="llbrush" />
          </div>

          <aside className="llside">
            <section>
              <h3>对齐</h3>
              <div className="row">
                <button type="button" onClick={autoAlign} disabled={busy}>
                  <ScanSearch size={14} /> 自动平移
                </button>
                <button type="button" onClick={() => offsetBy(0, 0)} disabled={busy}>
                  归零
                </button>
              </div>
              <div className="llnudge">
                <button type="button" onClick={(e) => nudge(0, -1, e.shiftKey)} disabled={busy} aria-label="上移">
                  ↑
                </button>
                <button type="button" onClick={(e) => nudge(-1, 0, e.shiftKey)} disabled={busy} aria-label="左移">
                  ←
                </button>
                <button type="button" onClick={(e) => nudge(0, 1, e.shiftKey)} disabled={busy} aria-label="下移">
                  ↓
                </button>
                <button type="button" onClick={(e) => nudge(1, 0, e.shiftKey)} disabled={busy} aria-label="右移">
                  →
                </button>
                <output>
                  X {offset[0]} / Y {offset[1]}
                </output>
              </div>
              <p className="llhint">AI 出图常整体偏移几像素，先对齐再识别，蒙版才准。按住 Shift 点方向键一次挪 10 px。</p>
            </section>

            <section>
              <h3>校色</h3>
              <label className="llcheck">
                <input type="checkbox" checked={colorP.auto} onChange={(e) => setColorP({ ...colorP, auto: e.target.checked })} />
                自动估算整体偏色
              </label>
              {slider("强度", colorP.strength, 0, 100, (v) => setColorP({ ...colorP, strength: v }), "%")}
              <div className="llrgb">
                {slider("红", colorP.r, -80, 80, (v) => setColorP({ ...colorP, r: v }))}
                {slider("绿", colorP.g, -80, 80, (v) => setColorP({ ...colorP, g: v }))}
                {slider("蓝", colorP.b, -80, 80, (v) => setColorP({ ...colorP, b: v }))}
              </div>
              <button type="button" onClick={recolor} disabled={busy}>
                按未修改区域重新估算
              </button>
              <p className="llhint">AI 重绘常带整体色偏，先校色再识别，能少选一大片「假改动」。</p>
            </section>

            <section>
              <h3>识别改动</h3>
              {slider("阈值", detect.threshold, 4, 100, (v) => setDetect({ ...detect, threshold: v }))}
              {slider("边缘外扩", detect.expand, 0, 16, (v) => setDetect({ ...detect, expand: v }), " px")}
              {slider("边缘羽化", detect.feather, 0, 16, (v) => setDetect({ ...detect, feather: v }), " px")}
              <div className="row">
                <button type="button" onClick={() => void run("正在重新识别…", () => applyDetect(true))} disabled={busy}>
                  重新识别
                </button>
                <button type="button" onClick={clearMask} disabled={busy}>
                  清空蒙版
                </button>
              </div>
              <p className="llhint">
                阈值越低选中的差异越多；当前改动面积 {(coverage * 100).toFixed(1)}%。
              </p>
            </section>

            <section>
              <h3>画笔</h3>
              {slider("直径", brushSize, 2, 600, setBrushSize, " px")}
              {slider("柔边", brushSoft, 0, 100, setBrushSoft, "%")}
              {slider("原图叠加", overlay, 0, 100, setOverlay, "%")}
              <p className="llhint">
                左键涂改、还原模式擦回原图；空格拖拽平移，Ctrl + 滚轮缩放，[ / ] 改直径，1 按住看原图，C 恢复自动蒙版。
              </p>
            </section>

            <section>
              <h3>收尾</h3>
              <div className="row">
                <button type="button" onClick={resetAll}>
                  重来
                </button>
                <button type="button" className="primary" onClick={exportPng} disabled={busy}>
                  <Download size={14} /> 下载 PNG
                </button>
              </div>
              <p className="llhint">PNG 里改动区之外是原图原始像素；PSD 分「原图 / AI 图（带蒙版）」两层，方便再修。</p>
            </section>
          </aside>
        </div>
      </div>

      {fileInputs}
      {toastView}
    </section>
  );
}
