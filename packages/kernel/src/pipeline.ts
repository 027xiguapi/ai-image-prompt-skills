/**
 * 流水线：语义片段按固定顺序拼装。
 *
 * 同一组编号、任何模型、任何时间，positive 完全一致 —— 这是"准确"的可验证形式。
 * 处理器按动作能力白名单有条件执行，顺序是常量，不许模型决定。
 */
import type { SemanticInstruction } from "./types.ts";
import type { BuildContext } from "./domain.ts";

type Processor = (ctx: BuildContext) => void;

const promptProcessor: Processor = (ctx) => {
  const { instruction } = ctx;
  const action = instruction.action;

  // 抠图 / 线稿 / 转码这类动作不产出画面描述，只下发任务
  ctx.positive.push(action.en);
  if (action.promptless) {
    // 任务名用 kind（cutout / transcode / separate），不是编号，便于下游执行器识别
    ctx.params.task = action.kind;
    return;
  }

  for (const style of instruction.styles) {
    const policy = instruction.styleActivation?.[style.id];
    const calibrated = Boolean(style.traitsEn || style.traits || style.reference);
    // 旧本地预设未登记激活特征，保持既有行为：直接渲染英文描述
    if (!calibrated) {
      ctx.positive.push(style.en);
      continue;
    }
    const nameLevel = policy?.nameActivation ?? "unknown";
    const traitsLevel = policy?.traitsActivation ?? "none";
    if (nameLevel === "strong") {
      if (style.name) ctx.positive.push(style.name);
      if (style.reference) ctx.positive.push(style.reference);
    }
    if (traitsLevel === "strong") ctx.positive.push(style.traitsEn ?? style.traits ?? style.en);
    if (policy?.useReferenceImage && style.preview) {
      const refs = Array.isArray(ctx.assets.styleReferences) ? (ctx.assets.styleReferences as string[]) : [];
      refs.push(style.preview);
      ctx.assets.styleReferences = refs;
    }
  }
  for (const color of instruction.colors) {
    ctx.positive.push(color.promptEn ?? color.promptZh ?? color.en ?? color.name);
  }
  // 用户补充永远在最后，不能覆盖编号语义
  if (instruction.customPrompt) ctx.positive.push(instruction.customPrompt);
};

const constraintProcessor: Processor = (ctx) => {
  for (const constraint of ctx.instruction.constraints) {
    for (const word of constraint.negative) ctx.negative.push(word);
    for (const word of constraint.keep ?? []) ctx.positive.push(word);
  }
};

const specProcessor: Processor = (ctx) => {
  const spec = ctx.instruction.spec;
  if (!spec) return;
  const keys: Array<keyof typeof spec> = [
    "width",
    "height",
    "ratio",
    "durationSec",
    "fps",
    "sampleRate",
    "channels",
    "format",
  ];
  for (const key of keys) {
    const value = spec[key];
    if (value !== undefined) ctx.params[String(key)] = value;
  }
};

const paramProcessor: Processor = (ctx) => {
  const param = ctx.instruction.param;
  if (!param) return;
  // 参数预设可以覆盖规格，语义上它就是"更具体的意图"
  Object.assign(ctx.params, param.payload);
};

const assetProcessor: Processor = (ctx) => {
  const i = ctx.instruction;
  if (i.referenceImage) ctx.assets.referenceImage = i.referenceImage;
  if (i.referenceImages?.length) ctx.assets.referenceImages = i.referenceImages;
  if (i.firstFrame) ctx.assets.firstFrame = i.firstFrame;
  if (i.lastFrame) ctx.assets.lastFrame = i.lastFrame;
  if (i.referenceAudio) ctx.assets.referenceAudio = i.referenceAudio;
};

const CHAIN: Array<{ name: string; run: Processor; enabled: (i: SemanticInstruction) => boolean }> = [
  { name: "prompt", run: promptProcessor, enabled: () => true },
  { name: "constraint", run: constraintProcessor, enabled: (i) => i.action.allows.constraint },
  { name: "spec", run: specProcessor, enabled: (i) => i.action.allows.spec },
  { name: "param", run: paramProcessor, enabled: (i) => i.action.allows.param },
  { name: "asset", run: assetProcessor, enabled: () => true },
];

export function runProcessors(instruction: SemanticInstruction): BuildContext {
  const ctx: BuildContext = {
    instruction,
    positive: [],
    negative: [],
    params: {},
    assets: {},
    warnings: [...instruction.warnings],
  };
  for (const step of CHAIN) {
    if (step.enabled(instruction)) step.run(ctx);
  }
  return ctx;
}
