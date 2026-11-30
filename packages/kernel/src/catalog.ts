/**
 * 多域 catalog 加载。
 *
 * 目录约定（每个领域包自带一份）：
 *   catalog/
 *     actions/      前缀 A- / VA- / AU-
 *     styles/       或 voices/（音频）
 *     specs/  params/  constraints/  bundles/
 *     rules.json    组合规则
 *     hints.json    检索提示表
 *
 * 结构错误一律进 loadErrors：带着坏数据启动，比启动失败更危险。
 */
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { DomainModule } from "./domain.ts";
import type {
  Catalog,
  ActionItem,
  StyleItem,
  SpecItem,
  ParamItem,
  ConstraintItem,
  BundleItem,
  RuleSpec,
  SearchHints,
  ItemBase,
} from "./types.ts";

function hasText(v: unknown): boolean {
  return typeof v === "string" && v.trim().length > 0;
}

function validateCommon(item: Record<string, unknown>, path: string, prefix: string, errors: string[]): void {
  if (!hasText(item.id)) {
    errors.push(`${path}: 缺少 id`);
    return;
  }
  if (!String(item.id).startsWith(prefix)) {
    errors.push(`${path}: id "${item.id}" 前缀应为 ${prefix}`);
  }
  if (!hasText(item.name)) errors.push(`${path}: 缺少 name`);
  if (!hasText(item.zh)) errors.push(`${path}: 缺少中文描述 zh`);
  if (!hasText(item.en)) errors.push(`${path}: 缺少英文描述 en`);
}

function loadDir<T extends ItemBase>(dir: string, prefix: string, errors: string[]): Map<string, T> {
  const map = new Map<string, T>();
  if (!existsSync(dir)) {
    errors.push(`目录不存在: ${dir}`);
    return map;
  }
  for (const file of readdirSync(dir)) {
    if (!file.endsWith(".json")) continue;
    const path = join(dir, file);
    let raw: Record<string, unknown>;
    try {
      raw = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    } catch {
      errors.push(`${path}: JSON 解析失败`);
      continue;
    }
    validateCommon(raw, path, prefix, errors);
    const id = raw.id as string;
    if (!hasText(id)) continue;
    if (map.has(id)) {
      errors.push(`${path}: id "${id}" 重复，编号不可复用`);
      continue;
    }
    const item = raw as unknown as T;
    if (item.status === "archived") continue;
    map.set(id, item);
  }
  return map;
}

function readJson<T>(path: string, fallback: T, errors: string[]): T {
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    errors.push(`${path}: JSON 解析失败`);
    return fallback;
  }
}

function validateRefs(catalog: Catalog): string[] {
  const errors: string[] = [];

  for (const action of catalog.actions.values()) {
    if (!action.allows || typeof action.allows !== "object") {
      errors.push(`${action.id}: 缺少 allows 能力声明`);
    }
    if (!Array.isArray(action.runtime) || action.runtime.length === 0) {
      errors.push(`${action.id}: 缺少 runtime 执行目标声明`);
    }
  }

  for (const param of catalog.params.values()) {
    if (!param.payload || typeof param.payload !== "object") errors.push(`${param.id}: 缺少 payload`);
  }

  for (const constraint of catalog.constraints.values()) {
    if (!Array.isArray(constraint.negative)) errors.push(`${constraint.id}: negative 必须是数组`);
  }

  for (const bundle of catalog.bundles.values()) {
    if (!catalog.actions.has(bundle.action)) errors.push(`${bundle.id}: 引用不存在的动作 ${bundle.action}`);
    for (const styleId of bundle.styles ?? []) {
      if (!catalog.styles.has(styleId)) errors.push(`${bundle.id}: 引用不存在的风格 ${styleId}`);
    }
    if (bundle.spec && !catalog.specs.has(bundle.spec)) errors.push(`${bundle.id}: 引用不存在的规格 ${bundle.spec}`);
    if (bundle.param && !catalog.params.has(bundle.param)) errors.push(`${bundle.id}: 引用不存在的参数 ${bundle.param}`);
    for (const kid of bundle.constraints ?? []) {
      if (!catalog.constraints.has(kid)) errors.push(`${bundle.id}: 引用不存在的约束 ${kid}`);
    }
  }

  return errors;
}

export function loadDomainCatalog(module: DomainModule, dir: string): Catalog {
  const errors: string[] = [];
  const p = module.prefixes;

  const catalog: Catalog = {
    domain: module.domain,
    dir,
    actions: loadDir<ActionItem>(join(dir, "actions"), p.action, errors),
    styles: loadDir<StyleItem>(join(dir, module.styleDir), p.style, errors),
    specs: loadDir<SpecItem>(join(dir, "specs"), p.spec, errors),
    params: loadDir<ParamItem>(join(dir, "params"), p.param, errors),
    constraints: loadDir<ConstraintItem>(join(dir, "constraints"), p.constraint, errors),
    bundles: loadDir<BundleItem>(join(dir, "bundles"), p.bundle, errors),
    rules: readJson<RuleSpec[]>(join(dir, "rules.json"), [], errors).filter((r) => r.enabled !== false),
    hints: readJson<SearchHints>(join(dir, "hints.json"), {}, errors),
    loadErrors: errors,
  };

  if (catalog.rules.length === 0) catalog.loadErrors.push(`缺少规则表 ${join(dir, "rules.json")}`);

  catalog.loadErrors.push(...validateRefs(catalog));
  return catalog;
}

export function findRule(catalog: Catalog, code: string): RuleSpec | undefined {
  return catalog.rules.find((r) => r.code === code);
}

export function catalogStats(catalog: Catalog): Record<string, number> {
  return {
    actions: catalog.actions.size,
    styles: catalog.styles.size,
    specs: catalog.specs.size,
    params: catalog.params.size,
    constraints: catalog.constraints.size,
    bundles: catalog.bundles.size,
    rules: catalog.rules.length,
  };
}
