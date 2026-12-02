/**
 * 能力注册表：把「哪个执行目标能干什么」从代码里搬成数据。
 *
 * 借鉴 dsh-images（多模型 API）与 dsh-drawai（交互式画布 / 帧序列）的分工：
 * 目标不再靠约定俗成，而是显式声明 modal / target / 是否支持蒙版、序列、画布、是否需要凭据。
 * 编排阶段就能判断某个目标能不能满足这次请求，而不是发出去再报错。
 */
import type { Domain, Issue } from "./types.ts";
import type { MediaType } from "./executors/types.ts";

export interface ProviderCapability {
  /** 执行目标名，与 payload.target / executor targets 对齐 */
  id: string;
  label?: string;
  media: MediaType[];
  domains?: Domain[];
  /** 具体能承接的 target，缺省等于 [id] */
  targets?: string[];
  maxResolution?: number;
  supportsMask?: boolean;
  supportsSequence?: boolean;
  supportsCanvas?: boolean;
  requiresCredential?: boolean;
  local?: boolean;
  notes?: string;
}

export interface CapabilityQuery {
  domain: Domain;
  target: string;
  needsMask?: boolean;
  needsSequence?: boolean;
  needsCanvas?: boolean;
}

/** 内置能力表，与实际执行器一一对应；宿主可整体替换 */
export const DEFAULT_PROVIDERS: ProviderCapability[] = [
  { id: "local", label: "本机图像处理", media: ["image"], domains: ["image"], targets: ["local"], local: true, notes: "sharp + tesseract，压缩/尺寸/格式/放大/抠图/OCR" },
  { id: "dsh-images", label: "DSH 图像插件", media: ["image"], domains: ["image"], targets: ["dsh-images"], supportsMask: true, supportsCanvas: true, requiresCredential: true, notes: "单张图生图、多模型、画廊、凭据" },
  { id: "minimax-h3", label: "MiniMax H3-Image", media: ["image"], domains: ["image"], targets: ["minimax-h3"], supportsCanvas: true, requiresCredential: true, notes: "文生图 / 参考图 / 图像编辑，最多 16 张参考图；需配置 MINIMAX_API_KEY，未配置时回退本机合成" },
  { id: "sd", label: "Stable Diffusion", media: ["image"], targets: ["sd"], supportsMask: true, requiresCredential: true },
  { id: "flux", label: "FLUX", media: ["image"], targets: ["flux"], supportsMask: true, requiresCredential: true },
  { id: "midjourney", label: "Midjourney", media: ["image"], targets: ["midjourney"], requiresCredential: true },
  { id: "preprocess", label: "预处理链", media: ["image"], targets: ["preprocess"], local: true },
  { id: "seedance", label: "Seedance", media: ["video"], targets: ["seedance"], supportsSequence: true, requiresCredential: true },
  { id: "kling", label: "Kling", media: ["video"], targets: ["kling"], supportsSequence: true, requiresCredential: true },
  { id: "comfyui", label: "ComfyUI 本地", media: ["video", "image"], targets: ["comfyui"], supportsSequence: true, supportsCanvas: true, local: true, notes: "本地工作流，动画 / 帧序列" },
  { id: "tts", label: "TTS", media: ["audio"], targets: ["tts", "audio-proc"], requiresCredential: true },
  { id: "mock", label: "兜底 mock", media: ["image", "video", "audio"], local: true },
];

export class CapabilityRegistry {
  #items: Map<string, ProviderCapability>;

  constructor(list: ProviderCapability[] = DEFAULT_PROVIDERS) {
    this.#items = new Map(list.map((p) => [p.id, { ...p }]));
  }

  get size(): number {
    return this.#items.size;
  }

  list(): ProviderCapability[] {
    return [...this.#items.values()];
  }

  register(item: ProviderCapability): void {
    this.#items.set(item.id, { ...item });
  }

  /** 按目标名精确查；targets 里列到也算 */
  find(target: string): ProviderCapability | undefined {
    const direct = this.#items.get(target);
    if (direct) return direct;
    return this.list().find((p) => (p.targets ?? []).includes(target));
  }

  /** 这个目标能不能接这个域 */
  supportsDomain(target: string, domain: Domain): boolean {
    const cap = this.find(target);
    if (!cap) return false;
    if (cap.domains) return cap.domains.includes(domain);
    return cap.media.includes(mediaOfDomain(domain));
  }

  /** 校验一次请求所要求的能力；返回问题列表，空表示通过 */
  assert(query: CapabilityQuery): Issue[] {
    const cap = this.find(query.target);
    if (!cap) {
      return [
        {
          level: "error",
          code: "CAPABILITY_MISSING",
          message: `未知执行目标 ${query.target}，能力表里没有它`,
          detail: `可用目标: ${[...this.#items.keys()].join(", ")}`,
        },
      ];
    }
    const issues: Issue[] = [];
    if (!this.supportsDomain(query.target, query.domain)) {
      issues.push({
        level: "error",
        code: "CAPABILITY_DOMAIN",
        message: `${query.target} 不支持 ${query.domain} 域`,
        detail: `它承载 ${cap.media.join("/")}${cap.domains ? `，域限定 ${cap.domains.join("/")}` : ""}`,
      });
    }
    if (query.needsMask && !cap.supportsMask) {
      issues.push({ level: "error", code: "CAPABILITY_MASK", message: `${query.target} 不支持蒙版编辑，局部重绘请换目标` });
    }
    if (query.needsSequence && !cap.supportsSequence) {
      issues.push({ level: "error", code: "CAPABILITY_SEQUENCE", message: `${query.target} 不支持帧序列 / 时间轴` });
    }
    if (query.needsCanvas && !cap.supportsCanvas) {
      issues.push({ level: "error", code: "CAPABILITY_CANVAS", message: `${query.target} 不支持画布文档` });
    }
    return issues;
  }

  /** 给某个域挑可用目标，按「本地优先 / 支持能力多者优先」排序 */
  recommend(domain: Domain, needs: { mask?: boolean; sequence?: boolean; canvas?: boolean; preferLocal?: boolean } = {}): ProviderCapability[] {
    return this.list()
      .filter((p) => this.supportsDomain(p.id, domain))
      .filter((p) => (needs.mask ? p.supportsMask : true))
      .filter((p) => (needs.sequence ? p.supportsSequence : true))
      .filter((p) => (needs.canvas ? p.supportsCanvas : true))
      .sort((a, b) => score(b, needs) - score(a, needs));
  }

  toJSON(): ProviderCapability[] {
    return this.list();
  }
}

function score(p: ProviderCapability, needs: { preferLocal?: boolean }): number {
  let s = 0;
  if (p.supportsMask) s += 1;
  if (p.supportsSequence) s += 1;
  if (p.supportsCanvas) s += 1;
  if (needs.preferLocal && p.local) s += 3;
  if (!p.requiresCredential) s += 1;
  return s;
}

function mediaOfDomain(domain: Domain): MediaType {
  return domain;
}
