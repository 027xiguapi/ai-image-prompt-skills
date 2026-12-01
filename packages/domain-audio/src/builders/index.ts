/** 音频域 builder */
import type { BuildContext, ModelPayload } from "@mediaforge/kernel";
import { basePayload } from "@mediaforge/kernel";

type Params = Record<string, unknown>;

function pick(params: Params, keys: string[]): Params {
  const out: Params = {};
  for (const key of keys) if (params[key] !== undefined) out[key] = params[key];
  return out;
}

/** TTS：文本 + 音色 + 语速音高 + 可选参考音频 */
export function buildTts(ctx: BuildContext): ModelPayload {
  const p = ctx.params;
  const params: Params = {
    // perLine / takes：逐句生成与每句遍数，整段一口气生成会吞掉句间停顿（见 AP-04）
    ...pick(p, ["sampleRate", "channels", "format", "speed", "pitch", "durationSec", "perLine", "takes"]),
    // 音色用编号 + 英文描述双写：有的模型吃 voice id，有的吃描述
    voice_ids: ctx.instruction.styles.map((s) => s.id),
    voice: ctx.instruction.styles.map((s) => s.en).join("; ") || undefined,
  };
  if (ctx.assets.referenceAudio) params.reference_audio = ctx.assets.referenceAudio;

  return basePayload(ctx, "audio", "tts", {
    positive: ctx.positive.join(", "),
    negative: ctx.negative.join(", "),
    params,
  });
}

/** 音乐生成：描述 + 时长 + 采样 */
export function buildMusic(ctx: BuildContext): ModelPayload {
  const p = ctx.params;
  const params: Params = {
    ...pick(p, ["sampleRate", "channels", "format", "durationSec", "speed"]),
    duration: p.durationSec,
    style_ids: ctx.instruction.styles.map((s) => s.id),
  };

  return basePayload(ctx, "audio", "music", {
    positive: ctx.positive.join(", "),
    negative: ctx.negative.join(", "),
    params,
  });
}

/** 音频处理：分离 / 降噪，只下发任务与输入 */
export function buildAudioProc(ctx: BuildContext): ModelPayload {
  const p = ctx.params;
  const params: Params = { task: typeof p.task === "string" ? p.task : ctx.instruction.action.kind };
  for (const key of ["sampleRate", "channels", "format"]) if (p[key] !== undefined) params[key] = p[key];
  if (ctx.assets.referenceAudio) params.input = ctx.assets.referenceAudio;

  return basePayload(ctx, "audio", "audio-proc", {
    positive: ctx.positive.join(", "),
    negative: ctx.negative.join(", "),
    params,
  });
}

export function buildAudioPayload(ctx: BuildContext, target: string): ModelPayload {
  switch (target) {
    case "music":
      return buildMusic(ctx);
    case "audio-proc":
      return buildAudioProc(ctx);
    case "tts":
    default:
      return buildTts(ctx);
  }
}
