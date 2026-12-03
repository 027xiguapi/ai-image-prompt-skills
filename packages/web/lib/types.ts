export interface GalleryEntry {
  id: string;
  kind: "asset" | "canvas" | "snapshot" | "text" | "design" | "deliverable";
  media: string;
  mime: string;
  sha256: string;
  path: string;
  bytes: number;
  createdAt: string;
  actionId?: string;
  provider?: string;
  params?: Record<string, unknown>;
  parentId?: string;
  tags?: string[];
  width?: number;
  height?: number;
  durationSec?: number;
  text?: string;
  note?: string;
  /** 对象存储（七牛云）副本；上传成功时 url 就是 CDN 地址 */
  oss?: {
    provider: string;
    key: string;
    url: string;
    status: "ok" | "failed";
    uploadedAt: string;
    error?: string;
  };
}

export interface GalleryStats {
  total: number;
  bytes: number;
  byMedia: Record<string, number>;
  byKind: Record<string, number>;
  providers: number;
}

export interface GalleryDoc {
  count: number;
  entries: GalleryEntry[];
  stats: GalleryStats;
}

export interface RefType {
  code: string;
  title: string;
  desc: string;
  aspect: string;
  file: string;
  category: string;
  specId: string;
  actionId: string;
  keywords?: string[];
  /** references/layouts/<code>.md 里的完整排版提示词 */
  prompt?: string;
}

export interface RefsDoc {
  version: string;
  note: string;
  source: { name: string; author: string; repo: string; licence: string };
  categories: { id: string; title: string; count: number }[];
  types: RefType[];
}

export interface TplCategory {
  id: string;
  title: string;
  prefix: string;
  accent: string;
  note: string;
  source: string[];
  count: number;
}

export interface TplItem {
  code: string;
  title: string;
  desc: string;
  category: string;
  aspect: string;
  specId: string;
  actionId: string;
  keywords?: string[];
  template: string;
  structure: string;
  light: string;
  palette: string;
  thumbs?: string[];
  /** 案例派生的模板（10-cases.json）直接指向案例样张，相对 references/ */
  image?: string;
  caseCategory?: string;
}

export interface TplsDoc {
  version: string;
  note: string;
  categories: TplCategory[];
  items: TplItem[];
  /** 过滤后的总数（服务端分页时使用） */
  total?: number;
  offset?: number;
  limit?: number;
}

export interface CaseSource {
  id: string;
  name: string;
  repo?: string;
  licence?: string;
}

export interface CaseItem {
  id: string;
  file: string;
  title?: string;
  category: string;
  source: string;
  author?: string;
  w?: number;
  h?: number;
  prompt?: string;
  sourceUrl?: string;
}

export interface CasesDoc {
  count: number;
  bySource: Record<string, number>;
  byCategory: Record<string, number>;
  sources: CaseSource[];
  items: CaseItem[];
  /** 过滤后的总数（服务端分页时使用） */
  total?: number;
  offset?: number;
  limit?: number;
}

export interface Provider {
  id: string;
  label?: string;
  media: string[];
  domains?: string[];
  targets?: string[];
  maxResolution?: number;
  supportsMask?: boolean;
  supportsSequence?: boolean;
  supportsCanvas?: boolean;
  requiresCredential?: boolean;
  local?: boolean;
  notes?: string;
}

export interface ToolResult {
  entry: GalleryEntry;
  raw?: Record<string, unknown>;
  latencyMs?: number;
  bytesBefore?: number;
}

export interface LightboxItem {
  src: string;
  caption: string;
}

/* ---------- 原子编辑 ---------- */

export type EditOp =
  | { op: "crop"; x: number; y: number; width: number; height: number }
  | { op: "resize"; width: number; height: number }
  | { op: "grade"; brightness?: number; saturation?: number; gamma?: number }
  | { op: "text"; text: string; x: number; y: number; size?: number; color?: string }
  | { op: "remove"; x: number; y: number; width: number; height: number }
  | { op: "composite"; assetId: string; x: number; y: number; opacity?: number };

export interface Issue {
  level: "error" | "warn" | "info";
  code: string;
  message: string;
}

export interface OpsResult {
  entry: GalleryEntry;
  stackSize: number;
}

export interface OpsUndoResult {
  entry?: GalleryEntry;
  canUndo: boolean;
}

export interface OpsRedoResult {
  entry: GalleryEntry;
  canRedo: boolean;
}

/* ---------- 画布 ---------- */

export type LayerKind = "image" | "text" | "shape" | "audio" | "group";

export interface CanvasLayer {
  id: string;
  kind: LayerKind;
  name?: string;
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
  updatedAt?: string;
}

/* ---------- 时间轴 ---------- */

export interface TimelineShot {
  id: string;
  startSec: number;
  durationSec: number;
  actionId: string;
  target?: string;
  params?: Record<string, unknown>;
  firstFrame?: string;
  lastFrame?: string;
  assetId?: string;
  note?: string;
}

export interface Timeline {
  version: 1;
  id: string;
  fps: number;
  durationSec?: number;
  shots: TimelineShot[];
  canvasId?: string;
}

export interface FramePlan {
  shotId: string;
  actionId: string;
  target?: string;
  fromFrame: number;
  toFrame: number;
  frameCount: number;
}

export interface TimelinePlan {
  ok: boolean;
  fps: number;
  durationSec: number;
  totalFrames: number;
  frames: FramePlan[];
  issues?: Issue[];
  capabilityIssues?: Issue[];
}
