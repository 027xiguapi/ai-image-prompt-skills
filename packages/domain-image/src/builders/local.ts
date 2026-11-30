/** 本地工具：压缩 / 改尺寸 / 转格式 / 放大 / 抠图 / OCR，只下发任务与参数 */
import type { BuildContext } from "@mediaforge/kernel";
import { basePayload } from "@mediaforge/kernel";

export function buildLocal(ctx: BuildContext) {
  return basePayload(ctx, "image", "local", {
    positive: ctx.positive.join(", "),
    negative: "",
    params: { ...ctx.params },
  });
}
