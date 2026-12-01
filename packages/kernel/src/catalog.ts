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
  Domain,
  StyleItem,
  SpecItem,
  ParamItem,
  ConstraintItem,
  BundleItem,
  RuleSpec,
  SearchHints,
  ItemBase,
  ColorItem,
  ActivationMatrix,
  ActivationPolicy,
  ActivationLevel,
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

/** 可选实体目录：目录缺失视为空库，不报错（视频 / 音频域不装载主题色） */
function loadOptionalDir<T extends ItemBase>(dir: string, prefix: string, errors: string[]): Map<string, T> {
  if (!existsSync(dir)) return new Map<string, T>();
  return loadDir<T>(dir, prefix, errors);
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

const FALLBACK_POLICY: ActivationPolicy = {
  nameActivation: "unknown",
  traitsActivation: "none",
  useReferenceImage: true,
};

const ACTIVATION_LEVELS: ActivationLevel[] = ["strong", "weak", "none", "unknown"];

function normalizeMatrix(raw: unknown, errors: string[], path: string): ActivationMatrix {
  const source = (raw ?? {}) as Partial<ActivationMatrix>;
  const defaultPolicy: ActivationPolicy = { ...FALLBACK_POLICY, ...(source.default ?? {}) };
  const models: ActivationMatrix["models"] = {};
  for (const [model, entry] of Object.entries(source.models ?? {})) {
    models[model] = { default: entry?.default ?? {}, styles: entry?.styles ?? {} };
  }
  for (const [model, entry] of Object.entries(models)) {
    for (const [slot, policy] of [["default", entry.default], ...Object.entries(entry.styles ?? {})] as Array<[string, Partial<ActivationPolicy>]>) {
      for (const levelKey of ["nameActivation", "traitsActivation"] as const) {
        const level = policy?.[levelKey];
        if (level !== undefined && !ACTIVATION_LEVELS.includes(level)) {
          errors.push(`${path}: ${model}/${slot}.${levelKey} 非法档位 ${String(level)}`);
        }
      }
    }
  }
  return { schemaVersion: source.schemaVersion, default: defaultPolicy, models };
}

/** 解析某模型 × 风格的有效激活策略：全局默认 → 模型默认 → 风格覆盖 */
export function resolvePolicy(matrix: ActivationMatrix, model: string, styleId: string): ActivationPolicy {
  const entry = matrix.models[model];
  return { ...matrix.default, ...(entry?.default ?? {}), ...(entry?.styles?.[styleId] ?? {}) };
}

export function validateRefs(catalog: Catalog): string[] {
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

  for (const color of catalog.colors.values()) {
    if (!color.promptZh && !color.promptEn) {
      errors.push(`${color.id}: 缺少配色提示词 promptZh/promptEn`);
    }
  }

  for (const [model, entry] of Object.entries(catalog.activation.models)) {
    for (const styleId of Object.keys(entry.styles ?? {})) {
      if (!catalog.styles.has(styleId)) errors.push(`激活矩阵 ${model}: 引用不存在的风格 ${styleId}`);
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
    colors: loadOptionalDir<ColorItem>(join(dir, "colors"), p.color, errors),
    activation: normalizeMatrix(
      readJson<unknown>(join(dir, "references", "model_capabilities.json"), null, errors),
      errors,
      join(dir, "references", "model_capabilities.json"),
    ),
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

/**
 * 可序列化的 catalog 快照。
 *
 * 用途：SKILL 包把 catalog 内联进单文件 bundle，装上就能校验，不需要磁盘上的 JSON。
 * 快照由构建时的 loadDomainCatalog 产出，因此包内快照与包内代码必然同版本。
 */
export interface PlainCatalog {
  domain: Domain;
  dir?: string;
  actions: ActionItem[];
  styles: StyleItem[];
  specs: SpecItem[];
  params: ParamItem[];
  constraints: ConstraintItem[];
  bundles: BundleItem[];
  colors: ColorItem[];
  activation: ActivationMatrix;
  rules: RuleSpec[];
  hints: SearchHints;
  loadErrors: string[];
}

export function serializeCatalog(catalog: Catalog): PlainCatalog {
  return {
    domain: catalog.domain,
    actions: [...catalog.actions.values()],
    styles: [...catalog.styles.values()],
    specs: [...catalog.specs.values()],
    params: [...catalog.params.values()],
    constraints: [...catalog.constraints.values()],
    bundles: [...catalog.bundles.values()],
    colors: [...catalog.colors.values()],
    activation: catalog.activation,
    rules: catalog.rules,
    hints: catalog.hints,
    loadErrors: catalog.loadErrors,
  };
}

export function hydrateCatalog(data: PlainCatalog): Catalog {
  const toMap = <T extends ItemBase>(items: T[]): Map<string, T> => new Map(items.map((item) => [item.id, item]));
  return {
    domain: data.domain,
    dir: data.dir ?? "<embedded>",
    actions: toMap(data.actions),
    styles: toMap(data.styles),
    specs: toMap(data.specs),
    params: toMap(data.params),
    constraints: toMap(data.constraints),
    bundles: toMap(data.bundles),
    colors: toMap(data.colors ?? []),
    activation: data.activation ?? { default: FALLBACK_POLICY, models: {} },
    rules: data.rules ?? [],
    hints: data.hints ?? {},
    loadErrors: data.loadErrors ?? [],
  };
}

export function catalogStats(catalog: Catalog): Record<string, number> {
  return {
    actions: catalog.actions.size,
    styles: catalog.styles.size,
    specs: catalog.specs.size,
    params: catalog.params.size,
    constraints: catalog.constraints.size,
    bundles: catalog.bundles.size,
    colors: catalog.colors.size,
    rules: catalog.rules.length,
  };
}
