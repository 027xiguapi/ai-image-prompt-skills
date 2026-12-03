/**
 * 分层文档：编辑器的结构化中间态，也是交付管线的输入契约。
 *
 * 和 CanvasDoc 的区别：
 * - CanvasDoc 面向时间轴，图层是扁平的；
 * - LayerDoc 面向编辑与交付，保留 group 层级、语义 role、文字样式和单层矢量。
 *
 * 设计原则和参考的「袜子分层导出」一致：语义写在源稿里，导出脚本只做确定性转换，
 * 不靠模型从画面猜部件。
 */
import type { Issue } from "./types.ts";

export type LayerRole =
  | "background"
  | "base"
  | "subject"
  | "pattern"
  | "text"
  | "shape"
  | "effect"
  | "mask"
  | "group"
  | "unknown";

export type LayerKind = "image" | "text" | "shape" | "effect" | "group";

export type LayerFidelity = "exact" | "approx" | "inferred";

export interface LayerBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LayerText {
  content: string;
  fontFamily: string;
  fontSize: number;
  fill: string;
  lineHeight?: number;
  align?: "left" | "center" | "right" | "justify";
  fontWeight?: string | number;
  fontStyle?: string;
  letterSpacing?: number;
}

export interface LayerTransform {
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  skewX?: number;
  skewY?: number;
}

export interface LayerNode {
  id: string;
  /** 交付命名的稳定依据；不要从画面猜 */
  role: LayerRole;
  /** 用户可见名 */
  name: string;
  kind: LayerKind;
  visible: boolean;
  locked?: boolean;
  opacity: number;
  blendMode?: string;
  z: number;
  bounds: LayerBounds;
  transform?: LayerTransform;
  /** 图片层引用画廊资产 */
  assetId?: string;
  /** 交付包内的图层 PNG 相对路径（可选，浏览器渲染时写入） */
  raster?: string;
  /** 单层 SVG 片段（形状 / 文字 / 矢量组） */
  vector?: { svg: string };
  text?: LayerText;
  /** 引用的遮罩层 id */
  clip?: string;
  effects?: Record<string, unknown>;
  /** group 才有 */
  children?: LayerNode[];
}

export interface LayerDocMeta {
  source: "fabric" | "psd" | "svg" | "ai" | "template" | "manual";
  fidelity: LayerFidelity;
  createdAt: string;
  generator: string;
  /** 源文件 / 设计稿 id，便于追溯 */
  sourceId?: string;
}

export interface LayerDoc {
  version: 1;
  id: string;
  name?: string;
  width: number;
  height: number;
  /** 画板在原始画布中的偏移（Fabric workarea 的 left/top） */
  origin?: { x: number; y: number };
  background?: string;
  layers: LayerNode[];
  meta: LayerDocMeta;
}

export const LAYER_ROLES: LayerRole[] = [
  "background",
  "base",
  "subject",
  "pattern",
  "text",
  "shape",
  "effect",
  "mask",
  "group",
  "unknown",
];

export const LAYER_KINDS: LayerKind[] = ["image", "text", "shape", "effect", "group"];

/** role 的中文名，导出时用于默认层名 */
export const ROLE_NAMES: Record<LayerRole, string> = {
  background: "背景",
  base: "底图",
  subject: "主体",
  pattern: "图案",
  text: "文字",
  shape: "形状",
  effect: "效果",
  mask: "遮罩",
  group: "组",
  unknown: "部件",
};

const ROLE_PATTERNS: Array<[LayerRole, RegExp]> = [
  ["background", /背景|background|^bg$|backdrop/i],
  ["mask", /遮罩|蒙版|mask/i],
  ["effect", /效果|滤镜|阴影|发光|effect|shadow|glow|filter/i],
  ["pattern", /花纹|图案|纹理|织纹|pattern|motif|texture/i],
  ["text", /文字|标题|文案|text|title|copy|caption/i],
  ["base", /底图|底袜|底色|base|body|underlay/i],
  ["subject", /主体|主图|人物|产品|subject|hero|product/i],
  ["group", /分组|组|group|folder/i],
];

export function isLayerRole(value: unknown): value is LayerRole {
  return typeof value === "string" && (LAYER_ROLES as string[]).includes(value);
}

export function isLayerKind(value: unknown): value is LayerKind {
  return typeof value === "string" && (LAYER_KINDS as string[]).includes(value);
}

/** 从层名 + kind 推断 role；推断不出时按 kind 给保守默认值 */
export function inferRole(name: string | undefined, kind: LayerKind): LayerRole {
  const text = String(name ?? "").trim();
  if (text) {
    for (const [role, pattern] of ROLE_PATTERNS) {
      if (pattern.test(text)) return role;
    }
  }
  switch (kind) {
    case "text":
      return "text";
    case "group":
      return "group";
    case "shape":
      return "shape";
    case "effect":
      return "effect";
    default:
      return "subject";
  }
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function checkBounds(bounds: LayerBounds, at: string, issues: Issue[]): void {
  for (const key of ["x", "y", "width", "height"] as const) {
    if (!isFiniteNumber(bounds[key])) {
      issues.push({ level: "error", code: "LAYER_GEOM", message: `${at}.bounds.${key} 必须是数字` });
    }
  }
  if (isFiniteNumber(bounds.width) && bounds.width < 0) {
    issues.push({ level: "error", code: "LAYER_GEOM", message: `${at}.bounds.width 不能为负` });
  }
  if (isFiniteNumber(bounds.height) && bounds.height < 0) {
    issues.push({ level: "error", code: "LAYER_GEOM", message: `${at}.bounds.height 不能为负` });
  }
}

/** 结构校验；错误会阻止导出，警告只记录到 manifest */
export function validateLayerDoc(doc: LayerDoc): Issue[] {
  const issues: Issue[] = [];
  if (!doc || doc.version !== 1) {
    return [{ level: "error", code: "LAYERDOC_VERSION", message: "LayerDoc 版本必须是 1" }];
  }
  if (!isFiniteNumber(doc.width) || !isFiniteNumber(doc.height) || doc.width <= 0 || doc.height <= 0) {
    issues.push({ level: "error", code: "LAYERDOC_SIZE", message: `画布尺寸非法: ${doc.width}×${doc.height}` });
  }
  if (!Array.isArray(doc.layers)) {
    issues.push({ level: "error", code: "LAYERDOC_LAYERS", message: "layers 必须是数组" });
    return issues;
  }
  if (doc.origin) {
    if (!isFiniteNumber(doc.origin.x) || !isFiniteNumber(doc.origin.y)) {
      issues.push({ level: "error", code: "LAYERDOC_ORIGIN", message: "origin.x / origin.y 必须是数字" });
    }
  }

  const ids = new Set<string>();
  const zs = new Set<number>();

  const visit = (node: LayerNode, path: string, depth: number): void => {
    const at = `${path}`;
    if (!node || typeof node !== "object") {
      issues.push({ level: "error", code: "LAYER_NODE", message: `${at} 不是图层对象` });
      return;
    }
    if (!node.id) issues.push({ level: "error", code: "LAYER_ID", message: `${at} 缺 id` });
    else if (ids.has(node.id)) issues.push({ level: "error", code: "LAYER_ID", message: `图层 id 重复: ${node.id}` });
    else ids.add(node.id);

    if (!isLayerKind(node.kind)) {
      issues.push({ level: "error", code: "LAYER_KIND", message: `${at}.kind 非法: ${String(node.kind)}` });
    }
    if (!isLayerRole(node.role)) {
      issues.push({ level: "warn", code: "LAYER_ROLE", message: `${at}.role 非法，导出时会回退为 unknown` });
    }
    if (typeof node.name !== "string" || !node.name.trim()) {
      issues.push({ level: "warn", code: "LAYER_NAME", message: `${at} 没有名称，导出时会生成默认名` });
    }
    if (typeof node.visible !== "boolean") {
      issues.push({ level: "warn", code: "LAYER_VISIBLE", message: `${at}.visible 不是布尔值` });
    }
    if (!isFiniteNumber(node.opacity) || node.opacity < 0 || node.opacity > 1) {
      issues.push({ level: "error", code: "LAYER_OPACITY", message: `${at}.opacity 必须在 0-1` });
    }
    if (isFiniteNumber(node.z)) {
      if (zs.has(node.z)) issues.push({ level: "warn", code: "LAYER_Z", message: `图层 ${node.id} 与其它层 z 值相同(${node.z})` });
      zs.add(node.z);
    } else {
      issues.push({ level: "error", code: "LAYER_Z", message: `${at}.z 必须是数字` });
    }
    if (!node.bounds || typeof node.bounds !== "object") {
      issues.push({ level: "error", code: "LAYER_BOUNDS", message: `${at}.bounds 必填` });
    } else {
      checkBounds(node.bounds, at, issues);
    }
    if (node.kind === "image" && !node.assetId && !node.raster) {
      issues.push({ level: "warn", code: "LAYER_ASSET", message: `图片层 ${node.id} 既没有 assetId 也没有 raster，交付时可能缺图` });
    }
    if (node.kind === "text") {
      if (!node.text?.content) issues.push({ level: "warn", code: "LAYER_TEXT", message: `文字层 ${node.id} 没有内容` });
      if (!node.text?.fontFamily) issues.push({ level: "warn", code: "LAYER_FONT", message: `文字层 ${node.id} 没有字体，SVG 交付会依赖系统字体` });
    }
    if (node.kind === "group") {
      if (!Array.isArray(node.children) || node.children.length === 0) {
        issues.push({ level: "warn", code: "LAYER_GROUP", message: `组 ${node.id} 没有子层` });
      }
    }
    if (depth > 32) {
      issues.push({ level: "error", code: "LAYER_DEPTH", message: `${at} 层级过深` });
      return;
    }
    for (const [index, child] of (node.children ?? []).entries()) {
      visit(child, `${at}.children[${index}]`, depth + 1);
    }
  };

  for (const [index, node] of doc.layers.entries()) visit(node, `layers[${index}]`, 0);
  return issues;
}

/** 补齐默认值、按 z 排序、递归归一化 */
export function normalizeLayerDoc(doc: LayerDoc): LayerDoc {
  const visit = (node: LayerNode, index: number): LayerNode => {
    const kind = isLayerKind(node.kind) ? node.kind : "image";
    const role = isLayerRole(node.role) ? node.role : inferRole(node.name, kind);
    const children = node.children?.map((child, i) => visit(child, i));
    return {
      ...node,
      kind,
      role,
      name: node.name?.trim() || ROLE_NAMES[role] + (index > 0 ? ` ${index + 1}` : ""),
      visible: node.visible !== false,
      opacity: isFiniteNumber(node.opacity) ? Math.min(1, Math.max(0, node.opacity)) : 1,
      z: isFiniteNumber(node.z) ? node.z : index,
      bounds: {
        x: isFiniteNumber(node.bounds?.x) ? node.bounds.x : 0,
        y: isFiniteNumber(node.bounds?.y) ? node.bounds.y : 0,
        width: isFiniteNumber(node.bounds?.width) ? node.bounds.width : 0,
        height: isFiniteNumber(node.bounds?.height) ? node.bounds.height : 0,
      },
      ...(children && children.length ? { children } : {}),
    };
  };

  const layers = doc.layers.map((node, i) => visit(node, i)).sort((a, b) => a.z - b.z);
  return {
    ...doc,
    version: 1,
    width: Math.max(1, Math.round(doc.width)),
    height: Math.max(1, Math.round(doc.height)),
    layers: layers.map((node, i) => ({ ...node, z: i })),
    meta: {
      source: doc.meta?.source ?? "manual",
      fidelity: doc.meta?.fidelity ?? "approx",
      createdAt: doc.meta?.createdAt ?? new Date().toISOString(),
      generator: doc.meta?.generator ?? "milktea",
      ...(doc.meta?.sourceId ? { sourceId: doc.meta.sourceId } : {}),
    },
  };
}

export interface FlatLayer {
  node: LayerNode;
  /** 从根到当前层的名称路径，例如「主图 / 阴影」 */
  path: string[];
  depth: number;
  /** 父级都可见时才算可见 */
  visible: boolean;
  /** 父级透明度相乘 */
  effectiveOpacity: number;
}

/** 深度优先展开，供渲染 / 校验 / manifest 使用 */
export function flattenLayers(doc: LayerDoc, opts: { includeGroups?: boolean } = {}): FlatLayer[] {
  const includeGroups = opts.includeGroups === true;
  const out: FlatLayer[] = [];
  const walk = (nodes: LayerNode[], parents: string[], depth: number, parentVisible: boolean, parentOpacity: number): void => {
    for (const node of [...nodes].sort((a, b) => a.z - b.z)) {
      const visible = parentVisible && node.visible !== false;
      const effectiveOpacity = parentOpacity * (isFiniteNumber(node.opacity) ? node.opacity : 1);
      const path = [...parents, node.name || node.id];
      if (node.kind !== "group" || includeGroups) {
        out.push({ node, path, depth, visible, effectiveOpacity });
      }
      if (node.children?.length) walk(node.children, path, depth + 1, visible, effectiveOpacity);
    }
  };
  walk(doc.layers ?? [], [], 0, true, 1);
  return out;
}

/** 只要真实像素层；组本身不产像素 */
export function leafLayers(doc: LayerDoc): FlatLayer[] {
  return flattenLayers(doc, { includeGroups: false });
}

/** 交付文件名安全化：保留中英文、数字、连字符，其余转连字符 */
export function safeFileStem(value: string | undefined): string {
  const cleaned = String(value ?? "")
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return cleaned || "design";
}

/** 找一层（递归） */
export function findLayer(doc: LayerDoc, id: string): LayerNode | undefined {
  const walk = (nodes: LayerNode[]): LayerNode | undefined => {
    for (const node of nodes) {
      if (node.id === id) return node;
      const hit = node.children ? walk(node.children) : undefined;
      if (hit) return hit;
    }
    return undefined;
  };
  return walk(doc.layers ?? []);
}
