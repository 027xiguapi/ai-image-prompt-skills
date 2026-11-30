/** Flux 系请求体 */
import type { BuildContext } from "@mediaforge/kernel";
import { basePayload } from "@mediaforge/kernel";

export function buildFlux(ctx: BuildContext) {
  const src = ctx.params;
  const params: Record<string, unknown> = {
    aspect_ratio: typeof src.ratio === "string" ? src.ratio : "1:1",
    width: typeof src.width === "number" ? src.width : 1024,
    height: typeof src.height === "number" ? src.height : 1024,
  };
  if (typeof src.cfg === "number") params.guidance = src.cfg;
  else if (typeof src.guidance === "number") params.guidance = src.guidance;
  if (typeof src.strength === "number") params.image_strength = src.strength;
  else if (typeof src.denoising === "number") params.image_strength = src.denoising;
  if (typeof src.steps === "number") params.steps = src.steps;
  if (ctx.params.task) params.task = ctx.params.task;

  return basePayload(ctx, "image", "flux", {
    positive: ctx.positive.join(", "),
    negative: ctx.negative.join(", "),
    params,
  });
}
