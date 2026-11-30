/** 视频域 builder：语义片段 → 各家视频模型请求体 */
import type { BuildContext, ModelPayload } from "@mediaforge/kernel";
import { basePayload } from "@mediaforge/kernel";

type Params = Record<string, unknown>;

function pick(params: Params, keys: string[]): Params {
  const out: Params = {};
  for (const key of keys) if (params[key] !== undefined) out[key] = params[key];
  return out;
}

/** Seedance 系：首尾帧 + 参考图 + 时长/帧率 */
export function buildSeedance(ctx: BuildContext): ModelPayload {
  const p = ctx.params;
  const params: Params = {
    ...pick(p, ["durationSec", "fps", "ratio", "width", "height", "strength", "guidance", "motion_scale"]),
    duration: p.durationSec,
    aspect_ratio: p.ratio,
  };
  if (ctx.assets.referenceImage) params.image = ctx.assets.referenceImage;
  if (ctx.assets.firstFrame) params.first_frame_image = ctx.assets.firstFrame;
  if (ctx.assets.lastFrame) params.last_frame_image = ctx.assets.lastFrame;

  return basePayload(ctx, "video", "seedance", {
    positive: ctx.positive.join(", "),
    negative: ctx.negative.join(", "),
    params,
  });
}

/** Kling 系：老式的 cfg_scale / image_tail 命名 */
export function buildKling(ctx: BuildContext): ModelPayload {
  const p = ctx.params;
  const params: Params = {
    ...pick(p, ["durationSec", "ratio", "width", "height", "strength", "guidance"]),
    duration: p.durationSec ?? 5,
    aspect_ratio: p.ratio,
  };
  if (typeof p.guidance === "number") params.cfg_scale = p.guidance;
  if (ctx.assets.referenceImage) params.image = ctx.assets.referenceImage;
  if (ctx.assets.firstFrame) params.image = ctx.assets.firstFrame;
  if (ctx.assets.lastFrame) params.image_tail = ctx.assets.lastFrame;

  return basePayload(ctx, "video", "kling", {
    positive: ctx.positive.join(", "),
    negative: ctx.negative.join(", "),
    params,
  });
}

/** 通用视频接口：原样透传规格参数，便于接任意自建服务 */
export function buildGenericVideo(ctx: BuildContext): ModelPayload {
  return basePayload(ctx, "video", "generic-video", {
    positive: ctx.positive.join(", "),
    negative: ctx.negative.join(", "),
    params: { ...ctx.params },
  });
}

/** 视频编辑：只下发任务与区域，不写画面描述 */
export function buildVideoEdit(ctx: BuildContext): ModelPayload {
  const p = ctx.params;
  const params: Params = { task: typeof p.task === "string" ? p.task : ctx.instruction.action.kind };
  for (const key of ["width", "height", "fps", "durationSec"]) if (p[key] !== undefined) params[key] = p[key];
  if (ctx.assets.referenceImage) params.input = ctx.assets.referenceImage;

  return basePayload(ctx, "video", "video-edit", {
    positive: ctx.positive.join(", "),
    negative: ctx.negative.join(", "),
    params,
  });
}

/** 转码：ffmpeg 参数，不带提示词语义 */
export function buildFfmpeg(ctx: BuildContext): ModelPayload {
  const p = ctx.params;
  const params: Params = { task: "transcode" };
  for (const key of ["width", "height", "fps", "durationSec", "format"]) if (p[key] !== undefined) params[key] = p[key];
  if (ctx.assets.referenceImage) params.input = ctx.assets.referenceImage;

  return basePayload(ctx, "video", "ffmpeg", {
    positive: ctx.positive.join(", "),
    negative: "",
    params,
  });
}

export function buildVideoPayload(ctx: BuildContext, target: string): ModelPayload {
  switch (target) {
    case "seedance":
      return buildSeedance(ctx);
    case "kling":
      return buildKling(ctx);
    case "video-edit":
      return buildVideoEdit(ctx);
    case "ffmpeg":
      return buildFfmpeg(ctx);
    case "generic-video":
    default:
      return buildGenericVideo(ctx);
  }
}
