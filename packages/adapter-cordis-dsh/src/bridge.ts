/**
 * 形态 C：DSH 桥接层（纯逻辑部分）。
 *
 * 职责边界：
 *   - 本文件负责：选号校验 → 产出 payload → 调宿主的生成函数
 *   - 本文件不负责：Provider 转发、凭据、附件落库、WebUI 画廊
 */
import type { Domain, Gateway, ModelPayload, Selection } from "@mediaforge/gateway";

export interface GenerateImageArgs {
  prompt: string;
  negative_prompt: string;
  size: string;
  aspect_ratio: string;
  strength?: number;
  steps?: number;
  image_weight?: number;
  reference_image?: string;
  task?: string;
}

export type GenerateImageFn = (args: GenerateImageArgs) => Promise<{ images: string[] }>;

export interface PreprocessFn {
  (args: { task: string; image: string; target_width?: number; target_height?: number }): Promise<{ images: string[] }>;
}

export interface BridgeDeps {
  gateway: Gateway;
  generateImage: GenerateImageFn;
  /** 抠图 / 线稿 / 超分 / 裁切走另一条执行链 */
  preprocess?: PreprocessFn;
}

export interface BridgeResult {
  ok: boolean;
  result: ReturnType<Gateway["compose"]>;
  images?: string[];
  needsExecutor?: string;
}

function toGenerateArgs(payload: ModelPayload): GenerateImageArgs {
  const p = payload.params as Record<string, unknown>;
  return {
    prompt: payload.positive,
    negative_prompt: payload.negative,
    size: String(p.size ?? "1024x1024"),
    aspect_ratio: String(p.aspect_ratio ?? "1:1"),
    strength: typeof p.strength === "number" ? p.strength : undefined,
    steps: typeof p.steps === "number" ? p.steps : undefined,
    image_weight: typeof p.image_weight === "number" ? p.image_weight : undefined,
    reference_image: payload.assets?.referenceImage,
    task: typeof p.task === "string" ? p.task : undefined,
  };
}

const PREPROCESS_KINDS = new Set(["cutout", "lineart", "upscale", "edit", "inpaint"]);

export function createBridge(deps: BridgeDeps) {
  async function generate(selection: Selection, domain: Domain = "image"): Promise<BridgeResult> {
    const result = deps.gateway.compose({ ...selection, target: "dsh-images" }, { domain });
    if (!result.ok || !result.payload) return { ok: false, result };

    const instruction = result.instruction!;
    const kind = instruction.action.kind;

    if (PREPROCESS_KINDS.has(kind)) {
      if (!deps.preprocess) return { ok: false, result, needsExecutor: `${instruction.action.id} 需要预处理执行器` };
      if (!selection.referenceImage) return { ok: false, result, needsExecutor: "预处理动作必须先提供参考图" };
      const p = result.payload.params as Record<string, unknown>;
      const images = await deps.preprocess({
        task: kind,
        image: selection.referenceImage,
        target_width: typeof p.target_width === "number" ? p.target_width : undefined,
        target_height: typeof p.target_height === "number" ? p.target_height : undefined,
      });
      return { ok: true, result, images: images.images };
    }

    const images = await deps.generateImage(toGenerateArgs(result.payload));
    return { ok: true, result, images: images.images };
  }

  return { generate };
}
