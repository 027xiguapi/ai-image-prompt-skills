/**
 * 通用领域类型。
 *
 * 相比 v0.1：不再假设"媒体一定是图片"。
 * 动作 kind 与 target 放开为字符串，由各领域模块自己收敛；
 * 规格 Spec 覆盖图片（宽高/比例）、视频（时长/帧率）、音频（采样率/声道）。
 */

export type Domain = "image" | "video" | "audio";

export type ItemStatus = "active" | "deprecated" | "archived";

export type Severity = "error" | "warn";

/** 能力白名单：键由领域自定义，例如 image 用 style/spec/param，video 用 motion/camera，audio 用 voice */
export type Capability = Record<string, boolean>;

export interface ItemBase {
  id: string;
  name: string;
  zh: string;
  en: string;
  tags?: string[];
  status?: ItemStatus;
  note?: string;
}

export interface ActionItem extends ItemBase {
  /** 顶层控制流，取值由领域定义，例如 t2i / i2v / tts */
  kind: string;
  allows: Capability;
  /** 可承载它的执行目标 */
  runtime: string[];
  /** true 表示该动作不产出画面描述（抠图 / 线稿 / 转码），只下发任务参数 */
  promptless?: boolean;
}

/** 画面风格；音频领域此概念表示音色 */
export interface StyleItem extends ItemBase {
  family?: string;
  weight?: number;
  preview?: string;
  /** 参考作者 / 风格名，强名称激活时随名称输出 */
  reference?: string;
  /** 中文核心特征，逐字保留，禁止压缩改写 */
  traits?: string;
  /** 英文核心特征，与 traits 语义等价，直接喂模型 */
  traitsEn?: string;
  /** 上游传统数字编号，仅溯源与画廊展示 */
  legacyNo?: string;
  /** 视频域本地渲染用的画板参数（纸色 / 墨色 / 重点色 / 底纹），其它域忽略 */
  video?: VideoPalette;
}

/** 白板讲解片的画板参数，由风格条目声明，执行器直接消费 */
export interface VideoPalette {
  paper?: string;
  ink?: string;
  accent?: string;
  sub?: string;
  grid?: "none" | "dots" | "grid" | "chalk";
  gridColor?: string;
  font?: string;
}

/** 激活档位：名称 / 特征在当前模型上是否被模型原生理解 */
export type ActivationLevel = "strong" | "weak" | "none" | "unknown";

export interface ActivationPolicy {
  nameActivation: ActivationLevel;
  traitsActivation: ActivationLevel;
  useReferenceImage: boolean;
}

export interface ActivationModelEntry {
  default?: Partial<ActivationPolicy>;
  styles?: Record<string, Partial<ActivationPolicy>>;
}

/** 模型 × 风格激活矩阵；未标定时走 default 兜底 */
export interface ActivationMatrix {
  schemaVersion?: number;
  default: ActivationPolicy;
  models: Record<string, ActivationModelEntry>;
}

/** 主题色条目（C- 编号） */
export interface ColorItem extends ItemBase {
  family?: string;
  /** 标准色值，前端取色 / 纯色底用，可缺省 */
  hex?: string;
  promptZh?: string;
  promptEn?: string;
  quoteZh?: string;
  quoteEn?: string;
  preview?: string;
}

export interface SpecItem {
  id: string;
  name: string;
  zh: string;
  en: string;
  // 图片 / 视频
  width?: number;
  height?: number;
  ratio?: string;
  // 视频
  durationSec?: number;
  fps?: number;
  // 音频
  sampleRate?: number;
  channels?: number;
  // 通用
  format?: string;
}

export interface ParamPayload {
  [key: string]: number | string | boolean | undefined;
}

export interface ParamItem extends ItemBase {
  payload: ParamPayload;
}

export interface ConstraintItem extends ItemBase {
  negative: string[];
  keep?: string[];
}

export interface BundleItem extends ItemBase {
  action: string;
  styles?: string[];
  spec?: string;
  param?: string;
  constraints?: string[];
}

export interface RuleSpec {
  id: string;
  level: Severity;
  code: string;
  message: string;
  enabled?: boolean;
}

/** 检索提示表，数据驱动，放在 catalog/<domain>/hints.json */
export interface PatternRule {
  pattern: string;
  id: string;
}

export interface SearchHints {
  /** 用户明确提到这类动作时优先命中，避免被生成类动作抢走 */
  actionRules?: PatternRule[];
  specHints?: PatternRule[];
  paramHints?: PatternRule[];
  constraintHints?: PatternRule[];
  defaultParam?: string;
}

export interface Catalog {
  domain: Domain;
  dir: string;
  actions: Map<string, ActionItem>;
  styles: Map<string, StyleItem>;
  specs: Map<string, SpecItem>;
  params: Map<string, ParamItem>;
  constraints: Map<string, ConstraintItem>;
  bundles: Map<string, BundleItem>;
  colors: Map<string, ColorItem>;
  activation: ActivationMatrix;
  rules: RuleSpec[];
  hints: SearchHints;
  /** 结构性错误；非空时不允许服务启动 */
  loadErrors: string[];
}

export interface Issue {
  level: Severity;
  code: string;
  message: string;
  detail?: string;
}

export interface Selection {
  /** 缺省时按编号前缀推断 */
  domain?: Domain;
  actionId?: string;
  styleIds?: string[];
  specId?: string;
  paramId?: string;
  constraintIds?: string[];
  bundleId?: string;
  customPrompt?: string;
  colorIds?: string[];
  referenceImage?: string;
  /** 多张参考图（图生图二创：选中样张 + 用户产品图），按数组顺序传给模型 */
  referenceImages?: string[];
  firstFrame?: string;
  lastFrame?: string;
  referenceAudio?: string;
  /** 分镜 / 讲解稿文件路径（白板讲解类动作用；相对路径按 cwd 解析） */
  scriptPath?: string;
  target?: string;
  loose?: boolean;
}

export interface SemanticInstruction {
  domain: Domain;
  action: ActionItem;
  styles: StyleItem[];
  spec?: SpecItem;
  param?: ParamItem;
  constraints: ConstraintItem[];
  colors: ColorItem[];
  customPrompt: string;
  referenceImage?: string;
  /** 多张参考图，优先级高于单张 referenceImage，随 payload 下发给模型执行器 */
  referenceImages?: string[];
  firstFrame?: string;
  lastFrame?: string;
  referenceAudio?: string;
  /** 分镜 / 讲解稿文件路径，随 payload 下发给本地执行器 */
  scriptPath?: string;
  bundle?: string;
  target: string;
  /** 每个风格在当前目标模型上的激活策略（按矩阵解析），供审计与回放 */
  styleActivation?: Record<string, ActivationPolicy>;
  warnings: Issue[];
}

export interface ModelPayload {
  domain: Domain;
  target: string;
  positive: string;
  negative: string;
  params: Record<string, unknown>;
  assets?: Record<string, unknown>;
  warnings: Issue[];
  meta: {
    actionId: string;
    styleIds: string[];
    specId?: string;
    paramId?: string;
    constraintIds: string[];
    bundle?: string;
    colorIds?: string[];
    activation?: Record<string, ActivationPolicy>;
    createdAt: string;
  };
}

export interface ComposeResult {
  ok: boolean;
  domain?: Domain;
  instruction?: SemanticInstruction;
  payload?: ModelPayload;
  errors: Issue[];
  warnings: Issue[];
}

export interface SearchHit {
  score: number;
  reason: string;
  suggestion: Selection;
  action: ActionItem;
  styles: StyleItem[];
}
