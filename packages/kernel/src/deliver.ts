/**
 * 交付契约：把 LayerDoc 变成可交付物时，所有输入 / 输出 / 清单都收敛在这里。
 *
 * 参考「袜子分层导出」的三段式：源稿 → 确定性导出 → 回读验收。
 * 差别在于这里的源稿是 LayerDoc，导出格式是 PSD / SVG / PNG，验收是重新合成比对。
 */
import type { Issue } from "./types.ts";
import { normalizeLayerDoc, safeFileStem, validateLayerDoc, type LayerDoc, type LayerFidelity, type LayerRole } from "./layers.ts";

export type DeliveryFormat = "psd" | "svg" | "png" | "json";

export const DELIVERY_FORMATS: DeliveryFormat[] = ["psd", "svg", "png", "json"];

/** 单层栅格输入：浏览器 / 外部工具已经渲染好的透明底 PNG */
export interface DeliveryRaster {
  layerId: string;
  /** PNG 字节 */
  data: Uint8Array;
  /** 相对画板左上角的偏移；缺省时用图层 bounds.x / bounds.y */
  left?: number;
  top?: number;
}

/** 逐层 SVG 片段，来自 Fabric 的 object.toSVG() 或外部生成 */
export interface DeliveryFragment {
  layerId: string;
  svg: string;
}

export interface DeliveryInput {
  doc: LayerDoc;
  /** 逐层透明底 PNG；PSD 包必需，SVG 可选 */
  rasters?: DeliveryRaster[];
  /** 逐层 SVG 片段；有则 SVG 输出保留矢量 */
  fragments?: DeliveryFragment[];
  /** 整图预览；用于校验和 PSD 合成图 */
  flat?: Uint8Array;
  formats?: DeliveryFormat[];
  /** 交付版本名，缺省用时间戳 */
  version?: string;
  /** 交付包名，缺省取 doc.name */
  name?: string;
  /** 校验阈值 */
  tolerance?: { maxChannelDiff?: number; maxFraction?: number; maxMean?: number };
  /** 编辑历史（原样写入 history.json） */
  history?: unknown;
  /** 合成校验失败时是否抛错；默认 true */
  strict?: boolean;
}

export interface DeliveryLayerRecord {
  id: string;
  name: string;
  role: LayerRole;
  visible: boolean;
  bounds: { x: number; y: number; width: number; height: number };
  fidelity: LayerFidelity;
  /** 包内路径 */
  raster?: string;
  /** 组路径，例如 ["主图"] */
  groupPath: string[];
}

export interface DeliveryCheck {
  kind: "composite" | "psd-roundtrip" | "svg-roundtrip" | "layer-count";
  method: string;
  threshold?: number;
  result: "pass" | "fail" | "skip";
  detail?: string;
}

export interface DeliveryFont {
  family: string;
  embedded: boolean;
  note?: string;
}

export interface DeliveryManifest {
  version: "1.0";
  package: { name: string; version: string; baseName: string };
  source: { designId: string; name?: string; fidelity: LayerFidelity; generator: string };
  canvas: { width: number; height: number; background?: string; origin: { x: number; y: number } };
  formats: DeliveryFormat[];
  layers: DeliveryLayerRecord[];
  fonts: DeliveryFont[];
  files: string[];
  checks: DeliveryCheck[];
  issues: Issue[];
  generatedAt: string;
  generator: string;
}

export interface DeliveryPlan {
  doc: LayerDoc;
  name: string;
  version: string;
  baseName: string;
  formats: DeliveryFormat[];
  files: string[];
  issues: Issue[];
}

export interface DeliveryResult {
  manifest: DeliveryManifest;
  files: Record<string, Uint8Array>;
  /** 整个交付包的 zip */
  zip: Uint8Array;
  ok: boolean;
}

const FORMAT_SET = new Set<string>(DELIVERY_FORMATS);

function timestampVersion(now = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

function fileFor(format: DeliveryFormat, baseName: string): string | undefined {
  switch (format) {
    case "psd":
      return `${baseName}.psd`;
    case "svg":
      return `${baseName}.svg`;
    case "png":
      return `${baseName}-preview.png`;
    case "json":
      return "source.mfdesign.json";
  }
}

/**
 * 校验 + 归一化 + 生成导出计划。
 * 和参考 skill 一样：目标扩展名不匹配、没有分层、缺输入都在这里拒绝，而不是导出后才发现。
 */
export function planDeliver(input: DeliveryInput, now = new Date()): DeliveryPlan {
  const raw = input?.doc;
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.layers)) {
    throw new DeliveryError("DELIVER_DOC", "缺少 LayerDoc，或 layers 不是数组", [
      { level: "error", code: "DELIVER_DOC", message: "缺少 LayerDoc，或 layers 不是数组" },
    ]);
  }
  if (!raw.layers.every((layer) => layer && typeof layer === "object")) {
    throw new DeliveryError("DELIVER_LAYER", "layers 里存在非图层对象", [
      { level: "error", code: "DELIVER_LAYER", message: "layers 里存在非图层对象" },
    ]);
  }
  if (!Number.isFinite(raw.width) || !Number.isFinite(raw.height) || raw.width <= 0 || raw.height <= 0) {
    throw new DeliveryError("DELIVER_SIZE", "画布尺寸非法", [
      { level: "error", code: "DELIVER_SIZE", message: `画布尺寸非法: ${raw.width}×${raw.height}` },
    ]);
  }
  const doc = normalizeLayerDoc(raw);
  const issues = validateLayerDoc(doc);
  const defaultFormats: DeliveryFormat[] = ["psd", "svg", "png", "json"];
  const formats: DeliveryFormat[] = [...new Set<DeliveryFormat>(input.formats ?? defaultFormats)];
  for (const format of formats) {
    if (!FORMAT_SET.has(format)) {
      issues.push({ level: "error", code: "DELIVER_FORMAT", message: `不支持的交付格式: ${String(format)}` });
    }
  }
  const layers = doc.layers ?? [];
  if (!layers.length) {
    issues.push({ level: "error", code: "DELIVER_EMPTY", message: "没有图层可交付" });
  }
  const leafCount = countLeaves(layers);
  if (leafCount < 1) {
    issues.push({ level: "error", code: "DELIVER_LAYERS", message: "没有可独立成层的部件" });
  }
  if (formats.includes("psd") && !input.rasters?.length) {
    issues.push({ level: "error", code: "DELIVER_RASTER", message: "导出 PSD 需要逐层 PNG（rasters）" });
  }

  const error = issues.find((i) => i.level === "error");
  if (error) {
    throw new DeliveryError(error.code, error.message, issues);
  }

  const name = safeFileStem(input.name ?? doc.name ?? doc.id);
  const version = safeFileStem(input.version ?? timestampVersion(now));
  const baseName = `${name}-${version}`;
  const files = formats.map((format) => fileFor(format, baseName)).filter((f): f is string => Boolean(f));

  return { doc, name, version, baseName, formats, files, issues };
}

export class DeliveryError extends Error {
  code: string;
  issues: Issue[];
  constructor(code: string, message: string, issues: Issue[] = []) {
    super(message);
    this.name = "DeliveryError";
    this.code = code;
    this.issues = issues;
  }
}

function countLeaves(nodes: NonNullable<LayerDoc["layers"]>): number {
  let count = 0;
  for (const node of nodes) {
    if (node.kind === "group") count += countLeaves(node.children ?? []);
    else count += 1;
  }
  return count;
}

/** 交付包的文件清单（zip 内路径） */
export function deliveryFileList(plan: DeliveryPlan): string[] {
  const files = new Set<string>(["manifest.json", "history.json", "source.mfdesign.json", "preview.png", "proof.png"]);
  for (const file of plan.files) files.add(file);
  return [...files];
}
