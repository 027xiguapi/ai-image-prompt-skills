/** dsh-images 插件 generate_image 入参映射 */
import type { BuildContext } from "@mediaforge/kernel";
import { basePayload } from "@mediaforge/kernel";

export function buildDshImages(ctx: BuildContext) {
  const src = ctx.params;
  const params: Record<string, unknown> = {
    prompt: ctx.positive.join(", "),
    negative_prompt: ctx.negative.join(", "),
    size: `${typeof src.width === "number" ? src.width : 1024}x${typeof src.height === "number" ? src.height : 1024}`,
    aspect_ratio: typeof src.ratio === "string" ? src.ratio : "1:1",
  };
  if (typeof src.strength === "number") params.strength = src.strength;
  else if (typeof src.denoising === "number") params.strength = src.denoising;
  if (typeof src.steps === "number") params.steps = src.steps;
  if (typeof src.iw === "number") params.image_weight = src.iw;
  if (ctx.params.task) params.task = ctx.params.task;

  return basePayload(ctx, "image", "dsh-images", {
    positive: String(params.prompt),
    negative: String(params.negative_prompt),
    params,
  });
}
