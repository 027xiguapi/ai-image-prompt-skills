/**
 * 画布文档：可序列化的图层集合，作为「画布」与「时间轴」之间的中间态。
 *
 * 借鉴 dsh-drawai 的交互式画布：AI 与人共同编辑的是同一份文档，
 * 因此它必须是纯数据（JSON），能存、能 diff、能回滚、能交给执行侧消耗。
 */
import type { Issue } from "./types.ts";
import { buildTimeline, type Timeline, type TimelineShot } from "./timeline.ts";

export type LayerKind = "image" | "text" | "shape" | "audio" | "group";

export interface CanvasLayer {
  id: string;
  kind: LayerKind;
  name?: string;
  /** 图像 / 音频层引用画廊资产 */
  assetId?: string;
  text?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  opacity?: number;
  z: number;
  locked?: boolean;
  /** 该图层对应的镜头/动作，供 canvasToTimeline 使用 */
  actionId?: string;
  target?: string;
  params?: Record<string, unknown>;
  durationSec?: number;
}

export interface CanvasDoc {
  version: 1;
  id: string;
  width: number;
  height: number;
  background?: string;
  fps?: number;
  layers: CanvasLayer[];
  updatedAt: string;
  note?: string;
}

export function createCanvas(input: { id?: string; width?: number; height?: number; fps?: number; background?: string } = {}): CanvasDoc {
  return {
    version: 1,
    id: input.id ?? `canvas-${Date.now().toString(36)}`,
    width: input.width ?? 1080,
    height: input.height ?? 1920,
    fps: input.fps ?? 24,
    background: input.background ?? "#ffffff",
    layers: [],
    updatedAt: new Date().toISOString(),
  };
}

export function validateCanvas(doc: CanvasDoc): Issue[] {
  const issues: Issue[] = [];
  if (!doc || doc.version !== 1) {
    return [{ level: "error", code: "CANVAS_VERSION", message: "画布文档版本必须是 1" }];
  }
  if (!Number.isFinite(doc.width) || !Number.isFinite(doc.height) || doc.width <= 0 || doc.height <= 0) {
    issues.push({ level: "error", code: "CANVAS_SIZE", message: `画布尺寸非法: ${doc.width}×${doc.height}` });
  }
  if (!Array.isArray(doc.layers)) {
    issues.push({ level: "error", code: "CANVAS_LAYERS", message: "layers 必须是数组" });
    return issues;
  }

  const ids = new Set<string>();
  const zs = new Set<number>();
  for (const [i, layer] of doc.layers.entries()) {
    const at = `layers[${i}]`;
    if (!layer.id) issues.push({ level: "error", code: "CANVAS_LAYER_ID", message: `${at} 缺 id` });
    else if (ids.has(layer.id)) issues.push({ level: "error", code: "CANVAS_LAYER_ID", message: `图层 id 重复: ${layer.id}` });
    else ids.add(layer.id);

    if (layer.kind === "image" && !layer.assetId) {
      issues.push({ level: "error", code: "CANVAS_LAYER_ASSET", message: `图像层 ${layer.id} 缺 assetId` });
    }
    if (layer.kind === "text" && !layer.text) {
      issues.push({ level: "warn", code: "CANVAS_LAYER_TEXT", message: `文字层 ${layer.id} 没有内容` });
    }
    for (const key of ["x", "y", "width", "height", "z"] as const) {
      if (!Number.isFinite(layer[key])) issues.push({ level: "error", code: "CANVAS_LAYER_GEOM", message: `${at}.${key} 必须是数字` });
    }
    if (layer.opacity !== undefined && (layer.opacity < 0 || layer.opacity > 1)) {
      issues.push({ level: "error", code: "CANVAS_LAYER_OPACITY", message: `${at}.opacity 必须在 0-1` });
    }
    if (zs.has(layer.z)) issues.push({ level: "warn", code: "CANVAS_LAYER_Z", message: `图层 ${layer.id} 与其它层 z 值相同(${layer.z})，叠放顺序不确定` });
    zs.add(layer.z);

    const outside = layer.x + layer.width < 0 || layer.y + layer.height < 0 || layer.x > doc.width || layer.y > doc.height;
    if (outside) issues.push({ level: "warn", code: "CANVAS_LAYER_OUTSIDE", message: `图层 ${layer.id} 完全在画布之外` });
  }
  return issues;
}

/** 归一化：按 z 排序、补齐默认值、刷新时间戳 */
export function normalizeCanvas(doc: CanvasDoc): CanvasDoc {
  const layers = [...doc.layers]
    .map((l, i) => ({
      ...l,
      z: Number.isFinite(l.z) ? l.z : i,
      opacity: l.opacity ?? 1,
      rotation: l.rotation ?? 0,
      name: l.name ?? l.id,
    }))
    .sort((a, b) => a.z - b.z);
  return { ...doc, layers, updatedAt: new Date().toISOString() };
}

export function addLayer(doc: CanvasDoc, layer: Omit<CanvasLayer, "z"> & { z?: number }): CanvasDoc {
  const z = layer.z ?? (doc.layers.length ? Math.max(...doc.layers.map((l) => l.z)) + 1 : 0);
  return normalizeCanvas({ ...doc, layers: [...doc.layers, { ...layer, z }] });
}

export function removeLayer(doc: CanvasDoc, layerId: string): CanvasDoc {
  return normalizeCanvas({ ...doc, layers: doc.layers.filter((l) => l.id !== layerId) });
}

/** 把带镜头信息的图层顺序铺成时间轴；没有 actionId 的图层按静态素材处理 */
export function canvasToTimeline(doc: CanvasDoc, opts: { fps?: number } = {}): Timeline {
  const shots: TimelineShot[] = doc.layers
    .filter((l) => !l.locked && (l.actionId || l.assetId || (l.kind === "text" && l.durationSec !== undefined)))
    .sort((a, b) => a.z - b.z)
    .map((l, i) => ({
      id: `shot-${i + 1}`,
      actionId: l.actionId ?? (l.kind === "text" ? "A-007" : "A-001"),
      startSec: 0,
      durationSec: l.durationSec ?? 2,
      ...(l.target ? { target: l.target } : {}),
      ...(l.params ? { params: l.params } : {}),
      ...(l.kind === "image" && l.assetId ? { assetId: l.assetId } : {}),
    }));
  return buildTimeline({ shots, fps: opts.fps ?? doc.fps ?? 24, canvasId: doc.id });
}

/** 从时间轴反推画布：每个镜头一层，方便在画布里继续调 */
export function timelineToCanvas(timeline: Timeline, opts: { width?: number; height?: number } = {}): CanvasDoc {
  const doc = createCanvas({ width: opts.width, height: opts.height, fps: timeline.fps, id: timeline.canvasId ?? `canvas-${timeline.id}` });
  const layers: CanvasLayer[] = timeline.shots
    .sort((a, b) => a.startSec - b.startSec)
    .map((shot, i) => ({
      id: `layer-${i + 1}`,
      kind: shot.assetId ? "image" : "group",
      name: shot.id,
      x: 0,
      y: 0,
      width: doc.width,
      height: doc.height,
      z: i,
      actionId: shot.actionId,
      ...(shot.target ? { target: shot.target } : {}),
      ...(shot.params ? { params: shot.params } : {}),
      durationSec: shot.durationSec,
      ...(shot.assetId ? { assetId: shot.assetId } : {}),
    }));
  return normalizeCanvas({ ...doc, layers });
}
