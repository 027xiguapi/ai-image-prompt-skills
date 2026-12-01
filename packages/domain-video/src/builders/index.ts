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
  // 序列类动作（VA-008）在云端也要显式声明 task，否则服务端按单段处理
  const task = typeof p.task === "string" ? p.task : ctx.instruction.action.kind === "sequence" ? "sequence" : undefined;
  if (task) params.task = task;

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
  if (typeof p.task === "string") params.task = p.task;
  else if (ctx.instruction.action.kind === "sequence") params.task = "sequence";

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

/** ComfyUI 本地工作流：帧序列 / 动画，按镜头段发请求，参数直接映射到节点输入 */
export function buildComfyUI(ctx: BuildContext): ModelPayload {
  const p = ctx.params;
  const params: Params = {
    task: typeof p.task === "string" ? p.task : ctx.instruction.action.kind,
    workflow: typeof p.workflow === "string" ? p.workflow : "default-animate",
    ...pick(p, ["fps", "durationSec", "width", "height", "frames", "seed", "steps", "cfg", "format"]),
  };
  if (ctx.assets.firstFrame) params.first_frame = ctx.assets.firstFrame;
  if (ctx.assets.lastFrame) params.last_frame = ctx.assets.lastFrame;
  if (ctx.assets.referenceImage) params.image = ctx.assets.referenceImage;
  if (Array.isArray(p.shots)) params.shots = p.shots;

  return basePayload(ctx, "video", "comfyui", {
    positive: ctx.positive.join(", "),
    negative: ctx.negative.join(", "),
    params,
  });
}

/** 白板讲解片：分镜稿 + 画板参数 → 本地渲染执行器的出片清单（不发请求） */
export function buildLocalVideo(ctx: BuildContext): ModelPayload {
  const p = ctx.params;
  const style = ctx.instruction.styles[0];
  const spec = ctx.instruction.spec;
  const palette = style?.video ?? {};
  const width = Number(p.width) || spec?.width || 1080;
  const height = Number(p.height) || spec?.height || 1920;
  const fps = Number(p.fps) || spec?.fps || 12;

  const script = ctx.instruction.scriptPath ?? (typeof p.script === "string" ? p.script : undefined);
  const narration = ctx.instruction.customPrompt || "";
  if (!script && !narration) {
    ctx.warnings.push({
      level: "warn",
      code: "SCRIPT_REQUIRED",
      message: "白板讲解片需要一份分镜稿：用 --script 给 .md / .json，或把口播写在 | 之后",
    });
  }

  const params: Params = {
    task: "whiteboard",
    mode: typeof p.mode === "string" ? p.mode : "single",
    width,
    height,
    fps,
    styleId: style?.id,
    palette,
    script,
    narration,
    tts: typeof p.tts === "string" ? p.tts : "auto",
    voice: typeof p.voice === "string" ? p.voice : "zh-CN-XiaoxiaoNeural",
    rate: typeof p.rate === "string" ? p.rate : "+0%",
    subtitles: p.subtitles !== false,
    drawRatio: Number(p.drawRatio) || 0.55,
    holdSec: Number(p.holdSec) || 0.4,
    leadSec: Number(p.leadSec) || 0.5,
    tailSec: Number(p.tailSec) || 0.8,
    ...pick(p, ["outDir", "maxScenes", "seed", "crf", "preset"]),
  };

  return basePayload(ctx, "video", "local-video", {
    positive: ctx.positive.join(", "),
    negative: ctx.negative.join(", "),
    params,
  });
}

/** 序列动作编出来的帧计划也走这个 target，保持 payload 形状一致 */
export function buildVideoPayload(ctx: BuildContext, target: string): ModelPayload {
  switch (target) {
    case "seedance":
      return buildSeedance(ctx);
    case "kling":
      return buildKling(ctx);
    case "comfyui":
      return buildComfyUI(ctx);
    case "video-edit":
      return buildVideoEdit(ctx);
    case "ffmpeg":
      return buildFfmpeg(ctx);
    case "local-video":
      return buildLocalVideo(ctx);
    case "generic-video":
    default:
      return buildGenericVideo(ctx);
  }
}
