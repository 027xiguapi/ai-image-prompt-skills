/**
 * 域内编排：编号 → 校验 → 语义指令 → payload。
 * 只产编排结果，永远不发请求。
 */
import type { Catalog, ComposeResult, Issue, Selection, SemanticInstruction, ActivationPolicy } from "./types.ts";
import type { DomainModule } from "./domain.ts";
import { resolve, expandBundle } from "./resolver.ts";
import { resolvePolicy } from "./catalog.ts";
import { validate, splitIssues } from "./rule-engine.ts";
import { runProcessors } from "./pipeline.ts";

export function composeWithDomain(module: DomainModule, catalog: Catalog, selection: Selection): ComposeResult {
  if (catalog.loadErrors.length > 0) {
    return {
      ok: false,
      domain: catalog.domain,
      errors: catalog.loadErrors.map((message) => ({ level: "error" as const, code: "CATALOG_INVALID", message })),
      warnings: [],
    };
  }

  const expanded = expandBundle(catalog, selection);
  if (expanded.missing.length > 0) {
    return {
      ok: false,
      domain: catalog.domain,
      errors: expanded.missing.map((id) => ({
        level: "error" as const,
        code: "UNKNOWN_ID",
        message: `引用了不存在的预设包 ${id}`,
      })),
      warnings: [],
    };
  }

  const resolved = resolve(catalog, expanded.selection);
  let issues = validate(catalog, resolved);

  if (selection.loose) {
    issues = issues.map((i) => {
      if (i.code === "UNKNOWN_ID" || i.code === "ACTION_REQUIRED") return i;
      return { ...i, level: "warn" as const };
    });
  }

  const { errors, warnings } = splitIssues(issues);
  if (errors.length > 0 || !resolved.action) {
    return { ok: false, domain: catalog.domain, errors, warnings };
  }

  const action = resolved.action;
  const requested = selection.target;
  const target =
    requested && action.runtime.includes(requested) ? requested : action.runtime[0] ?? module.defaultTarget;

  if (requested && !action.runtime.includes(requested)) {
    warnings.push({
      level: "warn",
      code: "TARGET_NOT_SUPPORTED",
      message: `${action.id} 不支持执行目标 ${requested}，已回退到 ${target}`,
    });
  }

  const param = action.allows.param ? resolved.param : undefined;
  const spec = action.allows.spec ? resolved.spec : undefined;
  const colors = action.allows.color ? resolved.colors : [];
  const styles = action.allows.style ? resolved.styles : [];

  const styleActivation: Record<string, ActivationPolicy> = {};
  for (const style of styles) styleActivation[style.id] = resolvePolicy(catalog.activation, target, style.id);

  const instruction: SemanticInstruction = {
    domain: catalog.domain,
    action,
    styles,
    spec,
    param,
    constraints: action.allows.constraint ? resolved.constraints : [],
    colors,
    customPrompt: resolved.customPrompt,
    referenceImage: resolved.assets.referenceImage,
    referenceImages: resolved.assets.referenceImages,
    firstFrame: resolved.assets.firstFrame,
    lastFrame: resolved.assets.lastFrame,
    referenceAudio: resolved.assets.referenceAudio,
    scriptPath: resolved.assets.scriptPath,
    bundle: expanded.bundleId,
    target,
    styleActivation,
    warnings,
  };

  const ctx = runProcessors(instruction);
  const payload = module.build(ctx, target);

  return { ok: true, domain: catalog.domain, instruction, payload, errors: [], warnings };
}

/** 供 gateway 复用：把错误转成统一形状 */
export function catalogInvalidErrors(messages: string[]): Issue[] {
  return messages.map((message) => ({ level: "error" as const, code: "CATALOG_INVALID", message }));
}
