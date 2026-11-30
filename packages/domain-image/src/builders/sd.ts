/** Stable Diffusion / ComfyUI 系请求体 */
import type { BuildContext } from "@mediaforge/kernel";
import { basePayload } from "@mediaforge/kernel";

function num(v: unknown, fallback: number): number {
  return typeof v === "number" ? v : fallback;
}

export function buildSd(ctx: BuildContext) {
  const src = ctx.params;
  const params: Record<string, unknown> = {
    width: num(src.width, 1024),
    height: num(src.height, 1024),
  };

  // 只映射该模型认识的键：iw / aspect_ratio 属于别的模型，不在这里透传
  if (typeof src.denoising === "number") params.denoising_strength = src.denoising;
  else if (typeof src.strength === "number") params.denoising_strength = src.strength;
  if (typeof src.cfg === "number") params.cfg_scale = src.cfg;
  if (typeof src.steps === "number") params.steps = src.steps;
  if (typeof src.iw === "number") params.ip_adapter_weight = src.iw;
  if (ctx.params.task) params.task = ctx.params.task;
  if (ctx.assets.referenceImage) params.init_image = ctx.assets.referenceImage;

  return basePayload(ctx, "image", "sd", {
    positive: ctx.positive.join(", "),
    negative: ctx.negative.join(", "),
    params,
  });
}
