/**
 * 规则引擎（领域无关）。
 *
 * 规则声明在各领域 catalog 的 rules.json 里，判定逻辑在这里按 code 实现。
 * 有 error 就不产出 payload —— 这是"准确"的硬闸门。
 */
import type { Catalog, Issue } from "./types.ts";
import type { ResolvedSelection } from "./resolver.ts";
import { findRule } from "./catalog.ts";

function issue(catalog: Catalog, code: string, fallback: string, level: "error" | "warn", detail?: string): Issue {
  const rule = findRule(catalog, code);
  return {
    level: rule?.level ?? level,
    code,
    message: rule?.message ?? fallback,
    detail,
  };
}

export function validate(catalog: Catalog, r: ResolvedSelection): Issue[] {
  const issues: Issue[] = [];

  for (const id of r.unknownIds) {
    issues.push(issue(catalog, "UNKNOWN_ID", `引用了不存在的编号 ${id}`, "error", id));
  }

  if (!r.action) {
    issues.push(issue(catalog, "ACTION_REQUIRED", "缺少动作编号", "error"));
    return issues;
  }
  const action = r.action;

  if (r.styles.length > 0 && !action.allows.style) {
    issues.push(issue(catalog, "STYLE_NOT_ALLOWED", `${action.id} 不接受风格编号`, "error", r.styles.map((s) => s.id).join(",")));
  }

  if (r.colors.length > 0 && !action.allows.color) {
    issues.push(issue(catalog, "COLOR_NOT_ALLOWED", `${action.id} 不接受主题色编号`, "error", r.colors.map((c) => c.id).join(",")));
  }

  if (r.colors.length > 2) {
    issues.push(issue(catalog, "COLOR_TOO_MANY", "主题色最多主色 + 点缀色两个", "warn", r.colors.map((c) => c.id).join(",")));
  }

  if (r.param && !action.allows.param) {
    issues.push(issue(catalog, "PARAM_NOT_ALLOWED", `${action.id} 不使用参数预设，${r.param.id} 被忽略`, "warn"));
  }

  const families = new Map<string, string[]>();
  for (const style of r.styles) {
    if (!style.family) continue;
    families.set(style.family, [...(families.get(style.family) ?? []), style.id]);
  }
  for (const [family, ids] of families) {
    if (ids.length > 1) {
      issues.push(issue(catalog, "STYLE_FAMILY_CONFLICT", `同族风格 ${family} 被多选`, "warn", ids.join(",")));
    }
  }

  for (const item of [action, ...r.styles, ...r.colors, ...(r.spec ? [r.spec] : []), ...(r.param ? [r.param] : []), ...r.constraints]) {
    if ((item as { status?: string }).status === "deprecated") {
      issues.push(issue(catalog, "DEPRECATED_ITEM", `${item.id} 已废弃`, "warn", item.id));
    }
  }

  // 需要素材却没有：图片用 referenceImage，视频用首帧，音频用参考音频
  const needsAsset = Boolean(action.allows.referenceImage || action.allows.referenceAudio || action.allows.firstFrame);
  const hasAsset = Boolean(r.assets.referenceImage || r.assets.referenceAudio || r.assets.firstFrame);
  if (needsAsset && !hasAsset) {
    issues.push(issue(catalog, "REFERENCE_REQUIRED", `${action.id} 需要参考素材`, "error"));
  }

  return issues;
}

export function splitIssues(issues: Issue[]): { errors: Issue[]; warnings: Issue[] } {
  return {
    errors: issues.filter((i) => i.level === "error"),
    warnings: issues.filter((i) => i.level === "warn"),
  };
}
