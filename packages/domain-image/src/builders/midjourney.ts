/** Midjourney：提示词 + 参数后缀，参考图走垫图 */
import type { BuildContext } from "@mediaforge/kernel";
import { basePayload } from "@mediaforge/kernel";

export function buildMidjourney(ctx: BuildContext) {
  const src = ctx.params;
  const flags: string[] = [];
  if (typeof src.ratio === "string") flags.push(`--ar ${src.ratio}`);
  if (typeof src.iw === "number") flags.push(`--iw ${src.iw}`);
  if (typeof src.steps === "number") flags.push(`--s ${src.steps}`);
  if (ctx.negative.length > 0) flags.push(`--no ${ctx.negative.map((n) => n.replace(/\s+/g, "-")).join(", ")}`);

  const params: Record<string, unknown> = {};
  if (ctx.assets.referenceImage) params.image_prompt = ctx.assets.referenceImage;

  return basePayload(ctx, "image", "midjourney", {
    positive: [ctx.positive.join(", "), ...flags].join(" "),
    negative: "",
    params,
  });
}
