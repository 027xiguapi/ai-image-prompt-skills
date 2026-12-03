"use client";

/**
 * 浏览器端交付渲染：把 Fabric 画布拆成逐层透明 PNG + 单层 SVG 片段。
 *
 * 为什么在浏览器做逐层渲染：
 * - Fabric 的滤镜、混合模式、自定义字体只有浏览器能原样复现；
 * - 服务端只负责打包、回读和校验，避免用 sharp 重绘导致视觉漂移。
 *
 * 这是参考 skill 里 isolated() + resvg 的等价物：每个部件单独渲染，
 * 但保留画板坐标，交给服务端按 bounds 放回 PSD / SVG。
 */
import type { Editor } from "@ydesign/core";
import type { FabricObject } from "fabric";
import { inferRole } from "@milktea/kernel/layers";
import type { LayerDoc, LayerKind, LayerNode, LayerText } from "@milktea/kernel/layers";
import type { DeliveryFragment } from "@milktea/kernel/deliver";
import { api } from "@/lib/api";
import type { GalleryEntry } from "@/lib/types";
import { blobToB64, canvasOf, exportBlob, workareaOf } from "../engine";

export interface BrowserRaster {
  layerId: string;
  pngB64: string;
  left: number;
  top: number;
}

export interface DeliveryResponse {
  entry: GalleryEntry;
  manifest: {
    package: { name: string; version: string; baseName: string };
    formats: string[];
    checks: Array<{ kind: string; result: string; detail?: string }>;
    layerCount?: number;
  };
}

const WORKAREA_ID = "workarea";

function topObjects(editor: Editor): FabricObject[] {
  return canvasOf(editor)
    .getObjects()
    .filter((obj) => obj.id !== WORKAREA_ID && obj.type !== "activeSelection");
}

function fabricKind(obj: FabricObject): LayerKind {
  const type = String(obj.type ?? "").toLowerCase();
  if (type.includes("text")) return "text";
  if (type === "image") return "image";
  if (type === "group") return "image";
  return "shape";
}

function defaultName(obj: FabricObject, index: number): string {
  const type = String(obj.type ?? "").toLowerCase();
  if (type.includes("text")) return `文字 ${index + 1}`;
  if (type === "image") return `图片 ${index + 1}`;
  if (type === "group") return `组 ${index + 1}`;
  return `形状 ${index + 1}`;
}

function readText(obj: FabricObject): LayerText | undefined {
  if (!String(obj.type ?? "").toLowerCase().includes("text")) return undefined;
  const text = obj as unknown as {
    text?: string;
    fontFamily?: string;
    fontSize?: number;
    fill?: unknown;
    lineHeight?: number;
    textAlign?: string;
    fontWeight?: string | number;
    fontStyle?: string;
    charSpacing?: number;
  };
  const fill = typeof text.fill === "string" ? text.fill : "#000000";
  return {
    content: String(text.text ?? ""),
    fontFamily: text.fontFamily ?? "sans-serif",
    fontSize: text.fontSize ?? 16,
    fill,
    lineHeight: text.lineHeight ?? 1.2,
    ...(text.textAlign === "left" || text.textAlign === "center" || text.textAlign === "right" || text.textAlign === "justify"
      ? { align: text.textAlign }
      : {}),
    ...(text.fontWeight ? { fontWeight: text.fontWeight } : {}),
    ...(text.fontStyle ? { fontStyle: text.fontStyle } : {}),
    ...(typeof text.charSpacing === "number" ? { letterSpacing: text.charSpacing / 1000 } : {}),
  };
}

function absoluteBounds(obj: FabricObject, origin: { x: number; y: number }) {
  const rect = obj.getBoundingRect();
  return {
    x: rect.left - origin.x,
    y: rect.top - origin.y,
    width: rect.width,
    height: rect.height,
  };
}

function ensureId(obj: FabricObject, index: number): string {
  const current = (obj as unknown as { id?: string }).id;
  if (typeof current === "string" && current.trim()) return current;
  const id = `layer-${index + 1}-${Math.random().toString(36).slice(2, 8)}`;
  obj.set({ id } as never);
  return id;
}

/** 从 Fabric 画布生成 LayerDoc；只取顶层对象，组按整组交付（Phase 1） */
export function collectLayerDoc(editor: Editor, name: string): LayerDoc {
  const wa = workareaOf(editor);
  const origin = { x: wa?.left ?? 0, y: wa?.top ?? 0 };
  const width = Math.round(wa?.width ?? 0);
  const height = Math.round(wa?.height ?? 0);
  const fill = wa?.fill;
  const objects = topObjects(editor);
  const layers: LayerNode[] = objects.map((obj, index) => {
    const kind = fabricKind(obj);
    const layerName = (obj as unknown as { name?: string }).name || defaultName(obj, index);
    const role = inferRole(layerName, kind);
    const assetId = (obj as unknown as { assetId?: string }).assetId;
    return {
      id: ensureId(obj, index),
      role,
      name: layerName,
      kind,
      visible: obj.visible !== false,
      opacity: typeof obj.opacity === "number" ? obj.opacity : 1,
      ...(typeof (obj as unknown as { globalCompositeOperation?: string }).globalCompositeOperation === "string"
        ? { blendMode: (obj as unknown as { globalCompositeOperation?: string }).globalCompositeOperation }
        : {}),
      z: index,
      bounds: absoluteBounds(obj, origin),
      ...(assetId ? { assetId } : {}),
      ...(kind === "text" ? { text: readText(obj) } : {}),
    };
  });

  return {
    version: 1,
    id: `design-${Date.now().toString(36)}`,
    name: name || "未命名设计",
    width: Math.max(1, width),
    height: Math.max(1, height),
    origin,
    ...(typeof fill === "string" ? { background: fill } : {}),
    layers,
    meta: {
      source: "fabric",
      fidelity: "exact",
      createdAt: new Date().toISOString(),
      generator: "milktea-web",
    },
  };
}

/**
 * 逐层渲染透明底 PNG。
 * 渲染时临时把 opacity 归 1、visible 置 true：透明度/显隐由 LayerDoc 承载，
 * 这样 PSD 的层透明度和图层开关才是可编辑的，而不是被烘进像素。
 */
export async function renderLayerRasters(editor: Editor, doc: LayerDoc, scale = 1): Promise<BrowserRaster[]> {
  const objects = topObjects(editor);
  const result: BrowserRaster[] = [];
  const canvas = canvasOf(editor);

  for (const [index, obj] of objects.entries()) {
    const node = doc.layers[index];
    if (!node) continue;
    const previous = { opacity: obj.opacity, visible: obj.visible };
    try {
      obj.set({ opacity: 1, visible: true });
      obj.setCoords();
      const el = obj.toCanvasElement({ multiplier: scale, enableRetinaScaling: false });
      if (!el.width || !el.height) continue;
      const dataUrl = el.toDataURL("image/png");
      const pngB64 = dataUrl.includes(",") ? dataUrl.split(",")[1] ?? "" : dataUrl;
      if (!pngB64) continue;
      result.push({
        layerId: node.id,
        pngB64,
        left: node.bounds.x,
        top: node.bounds.y,
      });
    } finally {
      obj.set({ opacity: previous.opacity, visible: previous.visible });
      obj.setCoords();
    }
  }
  canvas.requestRenderAll();
  return result;
}

/** 逐层 SVG 片段：Fabric 的 toSVG 保留文字/形状/图片与裁剪 */
export function collectFragments(editor: Editor, doc: LayerDoc): DeliveryFragment[] {
  const objects = topObjects(editor);
  const fragments: DeliveryFragment[] = [];
  for (const [index, obj] of objects.entries()) {
    const node = doc.layers[index];
    if (!node) continue;
    try {
      const svg = obj.toSVG();
      if (svg && svg.trim()) fragments.push({ layerId: node.id, svg });
    } catch {
      // 单层 SVG 失败不阻断交付，服务端会用 PNG 兜底
    }
  }
  return fragments;
}

/** 生成并上传交付包；返回画廊条目和 manifest */
export async function exportDelivery(editor: Editor, name: string): Promise<DeliveryResponse> {
  const doc = collectLayerDoc(editor, name);
  if (!doc.layers.length) throw new Error("画布为空，没有可交付的图层");

  const rasters = await renderLayerRasters(editor, doc, 1);
  const fragments = collectFragments(editor, doc);
  const flat = await exportBlob(editor, { format: "png", scale: 1 });
  const flatPngB64 = await blobToB64(flat);

  return api<DeliveryResponse>("/design/deliver", {
    method: "POST",
    body: JSON.stringify({
      doc,
      rasters,
      fragments,
      flatPngB64,
      formats: ["psd", "svg", "png", "json"],
      name,
    }),
  });
}
