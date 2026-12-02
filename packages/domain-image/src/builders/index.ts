/** 图片域 builder 分派 */
import type { BuildContext, ModelPayload } from "@milktea/kernel";
import { buildSd } from "./sd.ts";
import { buildFlux } from "./flux.ts";
import { buildMidjourney } from "./midjourney.ts";
import { buildDshImages } from "./dsh-images.ts";
import { buildPreprocess } from "./preprocess.ts";
import { buildLocal } from "./local.ts";

export function buildImagePayload(ctx: BuildContext, target: string): ModelPayload {
  switch (target) {
    case "sd":
      return buildSd(ctx);
    case "flux":
      return buildFlux(ctx);
    case "midjourney":
      return buildMidjourney(ctx);
    case "preprocess":
      return buildPreprocess(ctx);
    case "local":
      return buildLocal(ctx);
    case "dsh-images":
    default:
      return buildDshImages(ctx, target);
  }
}

export { buildSd, buildFlux, buildMidjourney, buildDshImages, buildPreprocess, buildLocal };
