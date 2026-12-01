/**
 * 领域模块契约。
 *
 * 一个领域 = 一套编号前缀 + 一份 catalog + 一组 builder。
 * 领域之间不互相 import，全部由 gateway 组装。
 */
import type { Catalog, Domain, ModelPayload, SemanticInstruction } from "./types.ts";

export interface DomainPrefixes {
  action: string;
  style: string;
  spec: string;
  param: string;
  constraint: string;
  bundle: string;
  color: string;
}

export interface BuildContext {
  instruction: SemanticInstruction;
  positive: string[];
  negative: string[];
  params: Record<string, unknown>;
  assets: Record<string, unknown>;
  warnings: SemanticInstruction["warnings"];
}

export interface DomainModule {
  domain: Domain;
  prefixes: DomainPrefixes;
  /** 音频用 voices，其余用 styles */
  styleDir: "styles" | "voices";
  targets: string[];
  defaultTarget: string;
  /** 领域专属的 payload 构建：把语义片段翻译成目标模型请求体 */
  build: (ctx: BuildContext, target: string) => ModelPayload;
}

export function metaOf(instruction: SemanticInstruction): ModelPayload["meta"] {
  return {
    actionId: instruction.action.id,
    styleIds: instruction.styles.map((s) => s.id),
    specId: instruction.spec?.id,
    paramId: instruction.param?.id,
    constraintIds: instruction.constraints.map((c) => c.id),
    bundle: instruction.bundle,
    colorIds: instruction.colors.map((c) => c.id),
    activation: instruction.styleActivation,
    createdAt: new Date().toISOString(),
  };
}

export function basePayload(
  ctx: BuildContext,
  domain: Domain,
  target: string,
  fields: { positive: string; negative: string; params: Record<string, unknown> },
): ModelPayload {
  return {
    domain,
    target,
    positive: fields.positive,
    negative: fields.negative,
    params: fields.params,
    assets: ctx.assets,
    warnings: ctx.warnings,
    meta: metaOf(ctx.instruction),
  };
}

export type { Catalog };
