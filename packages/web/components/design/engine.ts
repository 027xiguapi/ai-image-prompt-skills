"use client";

/**
 * 设计编辑器引擎封装（fabric.js 6 + @ydesign/core，MIT）
 *
 * @ydesign/core 提供画布/历史/标尺/辅助线/对齐/图层/场景 JSON/导出等 Handler；
 * 本文件只做业务命令层：新增对象、渐变、滤镜、水印、二维码、上传、保存。
 */
import { Editor, PROPERTIES_TO_INCLUDE, defaultEditorConfig, generateObjectId } from "@ydesign/core";
import type { EditorConfig } from "@ydesign/core";
import {
  ActiveSelection,
  Ellipse,
  FabricImage,
  FabricObject,
  Gradient,
  Group,
  Line,
  Path,
  PencilBrush,
  Polygon,
  Rect,
  Shadow,
  Textbox,
  Triangle,
  filters,
  loadSVGFromString,
  util,
} from "fabric";
import { api, localAssetUrl } from "@/lib/api";
import type { GalleryEntry } from "@/lib/types";

export const DESIGN_CANVAS_ID = "mf-design-canvas";

/** 需要随对象一起序列化的自定义字段（core 已把 id/name/locked 放进 customProperties）。 */
const EXTRA_PROPS = ["assetId", "actionId", "durationSec", "plugin", "watermark"];
function ensureCustomProps() {
  const current = (FabricObject.customProperties ?? []) as string[];
  FabricObject.customProperties = Array.from(new Set([...current, ...PROPERTIES_TO_INCLUDE, ...EXTRA_PROPS]));
}

export type DesignFormat = "png" | "jpeg" | "webp";

export interface DesignDoc {
  format: "milktea-design";
  version: 1;
  name: string;
  width: number;
  height: number;
  background: string;
  scene: unknown;
  /** 保存时生成的小缩略图（data URL），用于模板列表 */
  thumbnail?: string;
  updatedAt: string;
}

export interface FiltersState {
  grayscale: boolean;
  sepia: boolean;
  invert: boolean;
  blur: number;
  brightness: number;
  contrast: number;
  saturation: number;
}

export const EMPTY_FILTERS: FiltersState = {
  grayscale: false,
  sepia: false,
  invert: false,
  blur: 0,
  brightness: 0,
  contrast: 0,
  saturation: 0,
};

export function createDesignEditor(opts: {
  id?: string;
  container: HTMLElement;
  width: number;
  height: number;
  background?: string;
  viewportWidth?: number;
  viewportHeight?: number;
}): Editor {
  ensureCustomProps();
  const id = opts.id ?? DESIGN_CANVAS_ID;
  const config: Partial<EditorConfig> = {
    ...defaultEditorConfig,
    id,
    size: {
      width: opts.viewportWidth || opts.container.clientWidth || 1200,
      height: opts.viewportHeight || opts.container.clientHeight || 800,
    },
    background: "transparent",
    workareaConfig: {
      width: opts.width,
      height: opts.height,
      background: opts.background ?? "#ffffff",
    },
  };

  const editor = new Editor({ id, container: opts.container, config });

  // 标尺/辅助线：标尺白底，辅助线沿用站点砖红
  Object.assign(editor.rulerHandler.options, {
    ruleSize: 20,
    fontSize: 10,
    backgroundColor: "#ffffff",
    textColor: "#8b7f72",
    borderColor: "#e5e7eb",
    highlightColor: "#b0392a",
    guidelineColor: "#b0392a",
  });
  editor.guidelinesHandler.setConfig({ lineColor: "#b0392a", lineWidth: 1.2 });
  editor.guidelinesHandler.enable();
  editor.rulerHandler.enable();

  // 容器在 useEffect 中已布局完成，直接定画板尺寸并居中缩放；
  // 不用 requestAnimationFrame，避免 StrictMode 下组件已销毁、回调仍操作旧 canvas。
  try {
    editor.workareaHandler.setSize({ width: opts.width, height: opts.height });
    editor.workareaHandler.setWorkareaBgColor(opts.background ?? "#ffffff", false);
    fitArtboard(editor);
    editor.historyHandler.init();
    canvasOf(editor).requestRenderAll();
  } catch (e) {
    console.error("设计编辑器初始化失败", e);
  }

  return editor;
}

export function canvasOf(editor: Editor) {
  return editor.customCanvas.canvas;
}

export function workareaOf(editor: Editor) {
  return editor.workareaHandler.getWorkarea();
}

/** 把画板等比铺满并居中（core 的 zoomToFit 只缩放不居中）。 */
export function fitArtboard(editor: Editor) {
  const wa = workareaOf(editor);
  // 留 8% 边距，视觉上像参考图一样四周有留白
  editor.zoomHandler.zoomToRatio(editor.workareaHandler.fitRatio * 0.92);
  if (wa) editor.workareaHandler.setCenterFromObject(wa as never);
  canvasOf(editor).requestRenderAll();
}

export function artboardSize(editor: Editor) {
  const wa = workareaOf(editor);
  return { width: Math.round(wa?.width ?? 0), height: Math.round(wa?.height ?? 0), left: wa?.left ?? 0, top: wa?.top ?? 0 };
}

export function getAllObjects(editor: Editor): FabricObject[] {
  return canvasOf(editor)
    .getObjects()
    .filter((o) => o.id !== "workarea");
}

export function getSelected(editor: Editor): FabricObject[] {
  return canvasOf(editor).getActiveObjects().filter((o) => o.id !== "workarea");
}

export function selectObject(editor: Editor, obj: FabricObject | null) {
  const canvas = canvasOf(editor);
  if (!obj) canvas.discardActiveObject();
  else canvas.setActiveObject(obj);
  canvas.requestRenderAll();
}

export function commit(editor: Editor, type = "update") {
  editor.historyHandler.save(type as never);
  canvasOf(editor).requestRenderAll();
}

function withIdentity<T extends FabricObject>(obj: T, name: string): T {
  obj.set({ id: generateObjectId(), name });
  return obj;
}

export function centerObject(editor: Editor, obj: FabricObject, ratio = 0.8) {
  const wa = workareaOf(editor);
  if (!wa) return obj;
  const maxW = wa.width * ratio;
  const maxH = wa.height * ratio;
  const sw = obj.getScaledWidth() || obj.width || 1;
  const sh = obj.getScaledHeight() || obj.height || 1;
  const scale = Math.min(maxW / sw, maxH / sh, 1);
  obj.set({ scaleX: (obj.scaleX ?? 1) * scale, scaleY: (obj.scaleY ?? 1) * scale });
  obj.set({
    left: (wa.left ?? 0) + (wa.width - obj.getScaledWidth()) / 2,
    top: (wa.top ?? 0) + (wa.height - obj.getScaledHeight()) / 2,
  });
  obj.setCoords();
  return obj;
}

export function addObject(editor: Editor, obj: FabricObject, save = true) {
  const canvas = canvasOf(editor);
  canvas.add(obj);
  canvas.setActiveObject(obj);
  canvas.requestRenderAll();
  if (save) editor.historyHandler.save("add");
  return obj;
}

/* ---------------- 插入对象 ---------------- */

export function addText(editor: Editor, text = "双击编辑文字") {
  const wa = workareaOf(editor);
  const width = Math.min(520, Math.round((wa?.width ?? 800) * 0.62));
  const obj = withIdentity(
    new Textbox(text, {
      width,
      fontSize: 48,
      fontFamily: "Microsoft YaHei, PingFang SC, Source Han Sans SC, sans-serif",
      fill: "#2a2320",
      lineHeight: 1.2,
      textAlign: "left",
      left: 0,
      top: 0,
      editable: true,
    }),
    "文字",
  );
  centerObject(editor, obj, 1);
  return addObject(editor, obj);
}

export type ShapeKind = "rect" | "ellipse" | "triangle" | "line" | "arrow" | "polygon" | "star";

export function addShape(editor: Editor, kind: ShapeKind) {
  const wa = workareaOf(editor);
  const base = Math.min(wa?.width ?? 900, wa?.height ?? 900);
  const fill = "#d9b48f";
  const stroke = "#8a5b3d";
  let obj: FabricObject;
  switch (kind) {
    case "ellipse":
      obj = new Ellipse({ rx: base * 0.22, ry: base * 0.15, fill });
      break;
    case "triangle":
      obj = new Triangle({ width: base * 0.36, height: base * 0.32, fill });
      break;
    case "line":
      obj = new Line([0, 0, base * 0.5, 0], { stroke, strokeWidth: 6, strokeLineCap: "round" });
      break;
    case "arrow":
      obj = new Path(`M 0 0 L ${base * 0.42} 0 M ${base * 0.42 - 26} -22 L ${base * 0.42} 0 L ${base * 0.42 - 26} 22`, {
        fill: "",
        stroke,
        strokeWidth: 7,
        strokeLineCap: "round",
        strokeLineJoin: "round",
      });
      break;
    case "polygon":
      obj = new Polygon(regularPoints(6, base * 0.2), { fill, stroke, strokeWidth: 2 });
      break;
    case "star":
      obj = new Polygon(starPoints(base * 0.2), { fill, stroke, strokeWidth: 2 });
      break;
    default:
      obj = new Rect({ width: base * 0.36, height: base * 0.36, fill, rx: 0, ry: 0 });
  }
  const label = { rect: "矩形", ellipse: "椭圆", triangle: "三角形", line: "线条", arrow: "箭头", polygon: "多边形", star: "星形" }[kind];
  withIdentity(obj, label);
  centerObject(editor, obj, 0.7);
  return addObject(editor, obj);
}

function regularPoints(n: number, r: number) {
  return Array.from({ length: n }, (_, i) => {
    const a = (Math.PI * 2 * i) / n - Math.PI / 2;
    return { x: r + Math.cos(a) * r, y: r + Math.sin(a) * r };
  });
}

function starPoints(r: number) {
  return Array.from({ length: 10 }, (_, i) => {
    const rad = i % 2 === 0 ? r : r * 0.45;
    const a = (Math.PI * i) / 5 - Math.PI / 2;
    return { x: r + Math.cos(a) * rad, y: r + Math.sin(a) * rad };
  });
}

export async function addImageFromUrl(editor: Editor, url: string, name = "图片", opts?: { left?: number; top?: number; width?: number; height?: number; fullBleed?: boolean }) {
  const img = await FabricImage.fromURL(url, { crossOrigin: "anonymous" });
  withIdentity(img, name);
  const wa = workareaOf(editor);
  if (opts?.fullBleed && wa) {
    img.set({
      left: wa.left ?? 0,
      top: wa.top ?? 0,
      scaleX: wa.width / img.width,
      scaleY: wa.height / img.height,
    });
    img.setCoords();
  } else if (opts?.width) {
    img.scaleToWidth(opts.width);
    img.set({ left: opts.left ?? 0, top: opts.top ?? 0 });
    img.setCoords();
  } else {
    centerObject(editor, img, 0.8);
  }
  return addObject(editor, img);
}

export async function addSvg(editor: Editor, svg: string, name = "SVG") {
  const parsed = await loadSVGFromString(svg);
  const objects = (parsed.objects ?? []).filter(Boolean) as FabricObject[];
  if (!objects.length) throw new Error("SVG 里没有可插入的图形");
  const group = util.groupSVGElements(objects, parsed.options as never) as unknown as FabricObject;
  withIdentity(group, name);
  centerObject(editor, group, 0.8);
  return addObject(editor, group);
}

export async function addImageFile(editor: Editor, file: File) {
  const dataUrl = await fileToDataUrl(file);
  const uploaded = await uploadDataUrl(dataUrl, file.name || "上传图片", file.type || "image/png");
  return addImageFromUrl(editor, uploaded.url, file.name || "图片");
}

/* ---------------- 二维码 / 条形码 / 水印 ---------------- */

export async function addQrCode(editor: Editor, text: string) {
  const qrcode = (await import("qrcode-generator")).default as unknown as QrFactory;
  const qr = qrcode(0, "M");
  qr.addData(text || "https://milktea.local");
  qr.make();
  return addImageFromUrl(editor, qr.createDataURL(8, 16), "二维码");
}

type QrFactory = (typeNumber: number, errorCorrectionLevel: "L" | "M" | "Q" | "H") => {
  addData(data: string): void;
  make(): void;
  createDataURL(cellSize: number, margin: number): string;
};

export async function addBarcode(editor: Editor, text: string) {
  const mod = await import("jsbarcode");
  const JsBarcode = (mod as unknown as { default?: JsBarcodeFn }).default ?? (mod as unknown as JsBarcodeFn);
  const canvas = document.createElement("canvas");
  JsBarcode(canvas, text || "MILKTEA", {
    format: "CODE128",
    width: 3,
    height: 110,
    displayValue: true,
    margin: 12,
    lineColor: "#2a2320",
  });
  return addImageFromUrl(editor, canvas.toDataURL("image/png"), "条形码");
}

type JsBarcodeFn = (el: HTMLCanvasElement, text: string, opts?: Record<string, unknown>) => void;

export function addWatermark(
  editor: Editor,
  text: string,
  opts: { opacity?: number; fontSize?: number; angle?: number; tiled?: boolean; color?: string } = {},
) {
  const wa = workareaOf(editor);
  if (!wa) throw new Error("画板还没准备好");
  const opacity = opts.opacity ?? 0.18;
  const fontSize = opts.fontSize ?? 40;
  const angle = opts.angle ?? -24;
  const color = opts.color ?? "#2a2320";
  const make = (left: number, top: number) => {
    const t = new Textbox(text || "奶茶圈", {
      left,
      top,
      fontSize,
      fill: color,
      opacity,
      angle,
      fontFamily: "Microsoft YaHei, PingFang SC, sans-serif",
      selectable: true,
    });
    t.set({ id: generateObjectId(), name: "水印", watermark: true });
    return t;
  };
  let obj: FabricObject;
  if (opts.tiled) {
    const parts: FabricObject[] = [];
    const stepX = Math.max(220, fontSize * 5);
    const stepY = Math.max(160, fontSize * 3.2);
    for (let y = 20; y < wa.height; y += stepY) {
      for (let x = 10; x < wa.width; x += stepX) {
        parts.push(make((wa.left ?? 0) + x, (wa.top ?? 0) + y));
      }
    }
    const group = new Group(parts);
    group.set({ id: generateObjectId(), name: "水印" });
    (group as FabricObject & { watermark?: boolean }).watermark = true;
    obj = group;
  } else {
    obj = make((wa.left ?? 0) + wa.width / 2 - 80, (wa.top ?? 0) + wa.height - 120);
  }
  return addObject(editor, obj);
}

/* ---------------- 属性写入 ---------------- */

export function updateObjects(editor: Editor, updater: (obj: FabricObject) => void, save = true) {
  const objs = getSelected(editor);
  for (const obj of objs) updater(obj);
  for (const obj of objs) obj.setCoords();
  canvasOf(editor).requestRenderAll();
  if (save) editor.historyHandler.saveDebounced("update");
  return objs;
}

export function setSolidFill(editor: Editor, color: string) {
  return updateObjects(editor, (obj) => obj.set({ fill: color }));
}

export function setNoFill(editor: Editor) {
  return updateObjects(editor, (obj) => obj.set({ fill: "" }));
}

export function setGradient(editor: Editor, state: { type: "linear" | "radial"; from: string; to: string; angle?: number }) {
  return updateObjects(editor, (obj) => {
    const w = obj.width || 100;
    const h = obj.height || 100;
    const angle = ((state.angle ?? 0) * Math.PI) / 180;
    const cx = w / 2;
    const cy = h / 2;
    const r = Math.sqrt(w * w + h * h) / 2;
    const gradient =
      state.type === "linear"
        ? new Gradient({
            type: "linear",
            coords: {
              x1: cx - Math.cos(angle) * r,
              y1: cy - Math.sin(angle) * r,
              x2: cx + Math.cos(angle) * r,
              y2: cy + Math.sin(angle) * r,
            },
            colorStops: [
              { offset: 0, color: state.from },
              { offset: 1, color: state.to },
            ],
          })
        : new Gradient({
            type: "radial",
            coords: { x1: cx, y1: cy, r1: 0, x2: cx, y2: cy, r2: r },
            colorStops: [
              { offset: 0, color: state.from },
              { offset: 1, color: state.to },
            ],
          });
    obj.set({ fill: gradient });
  });
}

export function setStroke(editor: Editor, color: string, width: number, dash: number[] | null = null) {
  return updateObjects(editor, (obj) => obj.set({ stroke: width > 0 ? color : "", strokeWidth: width, strokeDashArray: dash }));
}

export function setShadow(editor: Editor, state: { enabled: boolean; color: string; blur: number; offsetX: number; offsetY: number }) {
  return updateObjects(editor, (obj) =>
    obj.set({
      shadow: state.enabled ? new Shadow({ color: state.color, blur: state.blur, offsetX: state.offsetX, offsetY: state.offsetY }) : null,
    }),
  );
}

export function setCornerRadius(editor: Editor, radius: number) {
  return updateObjects(editor, (obj) => {
    if (obj instanceof Rect) obj.set({ rx: radius, ry: radius });
  });
}

export function setOpacity(editor: Editor, opacity: number) {
  return updateObjects(editor, (obj) => obj.set({ opacity }));
}

export function setAngle(editor: Editor, angle: number) {
  return updateObjects(editor, (obj) => obj.set({ angle }));
}

/** 设置宽高时按比例缩放，避免图片/形状被拉伸；文字直接改 width。 */
export function setDimension(editor: Editor, axis: "width" | "height", value: number) {
  return updateObjects(editor, (obj) => {
    if (value <= 0) return;
    if (obj instanceof Textbox) {
      obj.set(axis === "width" ? { width: value } : { height: value });
      return;
    }
    if (axis === "width") obj.set({ scaleX: value / (obj.width || 1) });
    else obj.set({ scaleY: value / (obj.height || 1) });
  });
}

export function setPosition(editor: Editor, axis: "left" | "top", value: number) {
  return updateObjects(editor, (obj) => obj.set(axis === "left" ? { left: value } : { top: value }));
}

export function setObjectName(editor: Editor, name: string) {
  return updateObjects(editor, (obj) => obj.set({ name }));
}

/* ---------------- 文字样式 ---------------- */

export function setTextStyle(
  editor: Editor,
  style: Partial<{ fontFamily: string; fontSize: number; fontWeight: string | number; fontStyle: string; underline: boolean; textAlign: string; lineHeight: number; charSpacing: number; fill: string; stroke: string; strokeWidth: number }>,
) {
  return updateObjects(editor, (obj) => {
    if (obj instanceof Textbox) obj.set(style as never);
  });
}

/* ---------------- 图片滤镜 / 替换 / 裁剪 ---------------- */

export function filterStateOf(img: FabricImage): FiltersState {
  const state = { ...EMPTY_FILTERS };
  for (const f of img.filters ?? []) {
    const anyFilter = f as unknown as { type?: string; blur?: number; brightness?: number; contrast?: number; saturation?: number } & Record<string, unknown>;
    const type = String(anyFilter.type ?? "").toLowerCase();
    if (type.includes("grayscale")) state.grayscale = true;
    else if (type.includes("sepia")) state.sepia = true;
    else if (type.includes("invert")) state.invert = true;
    else if (type.includes("blur")) state.blur = anyFilter.blur ?? 0;
    else if (type.includes("brightness")) state.brightness = anyFilter.brightness ?? 0;
    else if (type.includes("contrast")) state.contrast = anyFilter.contrast ?? 0;
    else if (type.includes("saturation")) state.saturation = anyFilter.saturation ?? 0;
  }
  return state;
}

export function applyFilters(editor: Editor, state: FiltersState) {
  updateObjects(editor, (obj) => {
    if (!(obj instanceof FabricImage)) return;
    const list: never[] = [];
    if (state.grayscale) list.push(new filters.Grayscale() as never);
    if (state.sepia) list.push(new filters.Sepia() as never);
    if (state.invert) list.push(new filters.Invert() as never);
    if (state.blur > 0) list.push(new filters.Blur({ blur: state.blur } as never) as never);
    if (state.brightness !== 0) list.push(new filters.Brightness({ brightness: state.brightness } as never) as never);
    if (state.contrast !== 0) list.push(new filters.Contrast({ contrast: state.contrast } as never) as never);
    if (state.saturation !== 0) list.push(new filters.Saturation({ saturation: state.saturation } as never) as never);
    obj.filters = list as never;
    obj.applyFilters();
  });
}

export async function replaceImage(editor: Editor, src: string) {
  const objs = getSelected(editor).filter((o): o is FabricImage => o instanceof FabricImage);
  for (const img of objs) {
    const oldW = img.getScaledWidth();
    const oldH = img.getScaledHeight();
    await img.setSrc(src + (src.includes("?") ? "&" : "?") + "v=" + Date.now(), { crossOrigin: "anonymous" });
    // 保持原图层外框大小
    img.set({ scaleX: oldW / img.width, scaleY: oldH / img.height });
    img.applyFilters();
    img.setCoords();
  }
  canvasOf(editor).requestRenderAll();
  editor.historyHandler.save("update");
}

/** 用裁剪结果替换当前图片（保持原外框大小）。 */
export async function applyCroppedImage(editor: Editor, img: FabricImage, dataUrl: string) {
  const oldW = img.getScaledWidth();
  const oldH = img.getScaledHeight();
  const uploaded = await uploadDataUrl(dataUrl, "裁剪图片", "image/png");
  await img.setSrc(uploaded.url, { crossOrigin: "anonymous" });
  img.set({ scaleX: oldW / img.width, scaleY: oldH / img.height });
  img.applyFilters();
  img.setCoords();
  canvasOf(editor).requestRenderAll();
  editor.historyHandler.save("update");
}

/* ---------------- 对齐 / 分布 / 图层 / 组合 ---------------- */

export function align(editor: Editor, kind: "left" | "center" | "right" | "top" | "middle" | "bottom") {
  const { alignmentHandler } = editor;
  if (kind === "left") alignmentHandler.alignLeft();
  else if (kind === "center") alignmentHandler.alignCenter();
  else if (kind === "right") alignmentHandler.alignRight();
  else if (kind === "top") alignmentHandler.alignTop();
  else if (kind === "middle") alignmentHandler.alignMiddle();
  else alignmentHandler.alignBottom();
  canvasOf(editor).requestRenderAll();
}

export function distribute(editor: Editor, axis: "x" | "y") {
  const objs = getSelected(editor);
  if (objs.length < 3) return;
  const sorted = [...objs].sort((a, b) => (axis === "x" ? a.getBoundingRect().left - b.getBoundingRect().left : a.getBoundingRect().top - b.getBoundingRect().top));
  const first = sorted[0].getBoundingRect();
  const last = sorted[sorted.length - 1].getBoundingRect();
  const total = sorted.reduce((sum, o) => sum + (axis === "x" ? o.getBoundingRect().width : o.getBoundingRect().height), 0);
  const span = axis === "x" ? last.left + last.width - first.left : last.top + last.height - first.top;
  const gap = (span - total) / (sorted.length - 1);
  let cursor = axis === "x" ? first.left : first.top;
  for (const obj of sorted) {
    const rect = obj.getBoundingRect();
    if (axis === "x") obj.set({ left: (obj.left ?? 0) + (cursor - rect.left) });
    else obj.set({ top: (obj.top ?? 0) + (cursor - rect.top) });
    obj.setCoords();
    cursor += (axis === "x" ? rect.width : rect.height) + gap;
  }
  canvasOf(editor).requestRenderAll();
  editor.historyHandler.save("update");
}

export function layerAction(editor: Editor, action: "forward" | "backward" | "front" | "back") {
  if (action === "forward") editor.layerHandler.bringForward();
  else if (action === "backward") editor.layerHandler.sendBackwards();
  else if (action === "front") editor.layerHandler.bringToFront();
  else editor.layerHandler.sendToBack();
}

export function groupSelection(editor: Editor) {
  if (getSelected(editor).length > 1) editor.objectsHandler.group();
}
export function ungroupSelection(editor: Editor) {
  editor.objectsHandler.ungroup();
}

export function toggleLock(editor: Editor, obj: FabricObject) {
  if ((obj as FabricObject & { locked?: boolean }).locked) editor.lockHandler.unlock(obj.id);
  else editor.lockHandler.lock(obj.id);
  canvasOf(editor).requestRenderAll();
}

export function toggleVisible(editor: Editor, obj: FabricObject) {
  const visible = !obj.visible;
  obj.set({ visible });
  if (!visible) obj.set({ evented: false, selectable: false });
  else if (!(obj as FabricObject & { locked?: boolean }).locked) obj.set({ evented: true, selectable: true });
  canvasOf(editor).requestRenderAll();
  editor.historyHandler.save("update");
}

export function removeSelection(editor: Editor) {
  editor.objectsHandler.remove();
}

export function duplicateSelection(editor: Editor) {
  const canvas = canvasOf(editor);
  const objs = getSelected(editor);
  if (!objs.length) return;
  void Promise.all(
    objs.map(async (obj) => {
      const cloned = (await obj.clone([...(FabricObject.customProperties ?? [])])) as FabricObject;
      cloned.set({ id: generateObjectId(), left: (obj.left ?? 0) + 24, top: (obj.top ?? 0) + 24 });
      cloned.setCoords();
      canvas.add(cloned);
      return cloned;
    }),
  ).then((cloned) => {
    canvas.discardActiveObject();
    if (cloned.length === 1) canvas.setActiveObject(cloned[0]);
    else canvas.setActiveObject(new ActiveSelection(cloned, { canvas }));
    canvas.requestRenderAll();
    editor.historyHandler.save("add");
  });
}

/* ---------------- 剪贴板 ---------------- */

let clipboard: Record<string, unknown>[] = [];

const COPY_PROPS = ["id", "name", "assetId", "actionId", "durationSec", "plugin", "watermark", "locked", "src"];

export function copySelection(editor: Editor) {
  clipboard = getSelected(editor).map((obj) => obj.toObject(COPY_PROPS) as Record<string, unknown>);
  return clipboard.length;
}

export async function pasteClipboard(editor: Editor) {
  if (!clipboard.length) return;
  const canvas = canvasOf(editor);
  const objs = (await util.enlivenObjects(clipboard.map((o) => ({ ...o, crossOrigin: "anonymous" })))) as FabricObject[];
  objs.forEach((obj) => {
    obj.set({ id: generateObjectId(), left: (obj.left ?? 0) + 24, top: (obj.top ?? 0) + 24 });
    obj.setCoords();
    canvas.add(obj);
  });
  canvas.discardActiveObject();
  if (objs.length === 1) canvas.setActiveObject(objs[0]);
  else canvas.setActiveObject(new ActiveSelection(objs, { canvas }));
  canvas.requestRenderAll();
  editor.historyHandler.save("add");
}

export function hasClipboard() {
  return clipboard.length > 0;
}

/* ---------------- 画笔 ---------------- */

export function toggleDrawing(editor: Editor, on: boolean, opts?: { color?: string; width?: number }) {
  const canvas = canvasOf(editor);
  canvas.isDrawingMode = on;
  if (on) {
    const brush = new PencilBrush(canvas);
    brush.color = opts?.color ?? "#2a2320";
    brush.width = opts?.width ?? 4;
    canvas.freeDrawingBrush = brush;
  }
  return on;
}

/* ---------------- 画板 / 背景 ---------------- */

export function setArtboard(editor: Editor, width: number, height: number) {
  editor.workareaHandler.setSize({ width, height });
  fitArtboard(editor);
}

export function setBackgroundColor(editor: Editor, color: string) {
  editor.workareaHandler.setWorkareaBgColor(color, true);
}

/* ---------------- 导入 / 导出 / 保存 ---------------- */

export function buildDesignDoc(editor: Editor, name: string): DesignDoc {
  const wa = workareaOf(editor);
  const fill = wa?.fill;
  return {
    format: "milktea-design",
    version: 1,
    name,
    width: Math.round(wa?.width ?? 0),
    height: Math.round(wa?.height ?? 0),
    background: typeof fill === "string" ? fill : "#ffffff",
    scene: editor.sceneHandler.exportToJSON(),
    updatedAt: new Date().toISOString(),
  };
}

export async function loadDesignDoc(editor: Editor, doc: DesignDoc | { scene?: unknown; width?: number; height?: number; background?: string }) {
  const scene = (doc as DesignDoc).scene;
  if (!scene) throw new Error("设计稿缺少 scene");
  await editor.sceneHandler.importFromJSON(scene as never);
  if (doc.width && doc.height) editor.workareaHandler.setSize({ width: doc.width, height: doc.height });
  if (doc.background) editor.workareaHandler.setWorkareaBgColor(doc.background, false);
  fitArtboard(editor);
  editor.historyHandler.init();
  canvasOf(editor).requestRenderAll();
}

export async function saveDesign(editor: Editor, name: string): Promise<GalleryEntry> {
  const doc = buildDesignDoc(editor, name);
  try {
    doc.thumbnail = (await editor.sceneHandler.toThumbnail({ multiplier: 0.3, format: "jpeg", quality: 0.8 })) ?? undefined;
  } catch {
    /* 缩略图失败不影响保存 */
  }
  const res = await api<{ entry: GalleryEntry }>("/design", {
    method: "POST",
    body: JSON.stringify({ design: doc, note: name, width: doc.width, height: doc.height }),
  });
  return res.entry;
}

export async function loadDesign(id: string): Promise<DesignDoc> {
  const entry = await api<{ entry: GalleryEntry }>(`/gallery?id=${encodeURIComponent(id)}`);
  if (entry.entry.text) return JSON.parse(entry.entry.text) as DesignDoc;
  const res = await fetch(localAssetUrl(id));
  if (!res.ok) throw new Error(`设计稿读取失败：HTTP ${res.status}`);
  return (await res.json()) as DesignDoc;
}

export async function exportBlob(editor: Editor, opts: { format: DesignFormat; scale: number; quality?: number }): Promise<Blob> {
  const blob = await editor.rendererHandler.toBlob({
    multiplier: opts.scale,
    format: opts.format,
    quality: opts.quality ?? (opts.format === "png" ? undefined : 0.92),
  });
  if (!blob) throw new Error("导出失败：画布为空");
  return blob;
}

export function exportSvg(editor: Editor): string {
  const wa = workareaOf(editor);
  if (!wa) throw new Error("画板还没准备好");
  return (canvasOf(editor) as unknown as { toSVG(opts: Record<string, unknown>): string }).toSVG({
    width: wa.width,
    height: wa.height,
    viewBox: { x: wa.left ?? 0, y: wa.top ?? 0, width: wa.width, height: wa.height },
  });
}

export function downloadText(content: string, filename: string, mime = "application/json") {
  const blob = new Blob([content], { type: mime });
  downloadBlob(blob, filename);
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function saveBlobToGallery(blob: Blob, opts: { note: string; width: number; height: number }): Promise<GalleryEntry> {
  const b64 = await blobToB64(blob);
  const res = await api<{ entry: GalleryEntry }>("/gallery", {
    method: "POST",
    body: JSON.stringify({
      b64,
      mime: blob.type || "image/png",
      media: "image",
      tags: ["design-export"],
      note: opts.note,
      width: opts.width,
      height: opts.height,
    }),
  });
  return res.entry;
}

export function clearCanvas(editor: Editor) {
  editor.objectsHandler.clear();
  canvasOf(editor).requestRenderAll();
  editor.historyHandler.save("remove");
}

/** 移除图片的裁切框（clipPath）；我们目前的裁剪是破坏式换源，这里至少清掉 clipPath。 */
export function removeImageMask(editor: Editor) {
  updateObjects(editor, (obj) => {
    if (obj instanceof FabricImage) obj.set({ clipPath: undefined });
  });
}

/* ---------------- 工具 ---------------- */

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("读取文件失败"));
    reader.readAsDataURL(file);
  });
}

export function blobToB64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? "").split(",")[1] || "");
    reader.onerror = () => reject(reader.error ?? new Error("读取数据失败"));
    reader.readAsDataURL(blob);
  });
}

export async function uploadDataUrl(dataUrl: string, note: string, mime = "image/png"): Promise<{ entry: GalleryEntry; url: string }> {
  const b64 = dataUrl.includes(",") ? dataUrl.split(",")[1] || "" : dataUrl;
  const res = await api<{ entry: GalleryEntry }>("/gallery", {
    method: "POST",
    body: JSON.stringify({ b64, mime, media: "image", tags: ["design-upload"], note }),
  });
  return { entry: res.entry, url: localAssetUrl(res.entry.id) };
}

/** 读取 SVG 文本文件 */
export async function fileToText(file: File): Promise<string> {
  return file.text();
}

/**
 * 带下载进度的 fetch：大文件（示例 PSD 100MB+）不能干等着转圈。
 * 服务端没给 Content-Length 时退回普通 blob()。
 */
export async function fetchBlobWithProgress(
  url: string,
  onProgress?: (received: number, total: number) => void,
): Promise<Blob> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`下载失败：HTTP ${res.status}`);
  const total = Number(res.headers.get("content-length") || 0);
  if (!res.body || !total) return res.blob();

  const reader = res.body.getReader();
  const chunks: BlobPart[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    onProgress?.(received, total);
  }
  return new Blob(chunks, { type: res.headers.get("content-type") || "application/octet-stream" });
}


/** 画板预设 */
export const ARTBOARD_PRESETS = [
  { label: "正方形 1080", width: 1080, height: 1080 },
  { label: "竖版 1080×1920", width: 1080, height: 1920 },
  { label: "横版 1920×1080", width: 1920, height: 1080 },
  { label: "海报 1200×1600", width: 1200, height: 1600 },
  { label: "封面 900×500", width: 900, height: 500 },
] as const;
