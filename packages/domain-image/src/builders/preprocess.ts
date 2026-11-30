/** 预处理 / 抠图 / 超分：只下发任务与尺寸，不含画面描述 */
import type { BuildContext } from "@mediaforge/kernel";
import { basePayload } from "@mediaforge/kernel";

export function buildPreprocess(ctx: BuildContext) {
  const src = ctx.params;
  const params: Record<string, unknown> = { task: typeof src.task === "string" ? src.task : ctx.instruction.action.kind };
  if (typeof src.width === "number") params.target_width = src.width;
  if (typeof src.height === "number") params.target_height = src.height;
  if (typeof src.format === "string") params.format = src.format;

  return basePayload(ctx, "image", "preprocess", {
    positive: ctx.positive.join(", "),
    negative: "",
    params,
  });
}
