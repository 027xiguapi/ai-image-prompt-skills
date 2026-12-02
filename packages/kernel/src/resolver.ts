/**
 * Resolver：编号 → 实体。查不到就是错误，不 fallback。
 */
import type {
  ActionItem,
  Catalog,
  ColorItem,
  ConstraintItem,
  ParamItem,
  Selection,
  SpecItem,
  StyleItem,
} from "./types.ts";

export interface ResolvedSelection {
  action?: ActionItem;
  styles: StyleItem[];
  colors: ColorItem[];
  spec?: SpecItem;
  param?: ParamItem;
  constraints: ConstraintItem[];
  customPrompt: string;
  assets: {
    referenceImage?: string;
    referenceImages?: string[];
    firstFrame?: string;
    lastFrame?: string;
    referenceAudio?: string;
    scriptPath?: string;
  };
  bundleId?: string;
  target?: string;
  unknownIds: string[];
}

export function resolve(catalog: Catalog, selection: Selection): ResolvedSelection {
  const unknownIds: string[] = [];
  const styles: StyleItem[] = [];
  const constraints: ConstraintItem[] = [];
  const colors: ColorItem[] = [];

  const actionId = selection.actionId?.trim().toUpperCase();
  let action: ActionItem | undefined;
  if (actionId) {
    action = catalog.actions.get(actionId);
    if (!action) unknownIds.push(actionId);
  }

  for (const raw of selection.styleIds ?? []) {
    const id = raw.trim().toUpperCase();
    const style = catalog.styles.get(id);
    if (style) styles.push(style);
    else unknownIds.push(id);
  }

  let spec: SpecItem | undefined;
  if (selection.specId) {
    spec = catalog.specs.get(selection.specId.trim().toUpperCase());
    if (!spec) unknownIds.push(selection.specId);
  }

  let param: ParamItem | undefined;
  if (selection.paramId) {
    param = catalog.params.get(selection.paramId.trim().toUpperCase());
    if (!param) unknownIds.push(selection.paramId);
  }

  for (const raw of selection.constraintIds ?? []) {
    const id = raw.trim().toUpperCase();
    const constraint = catalog.constraints.get(id);
    if (constraint) constraints.push(constraint);
    else unknownIds.push(id);
  }

  for (const raw of selection.colorIds ?? []) {
    const id = raw.trim().toUpperCase();
    const color = catalog.colors.get(id);
    if (color) colors.push(color);
    else unknownIds.push(id);
  }

  return {
    action,
    styles,
    colors,
    spec,
    param,
    constraints,
    customPrompt: (selection.customPrompt ?? "").trim(),
    assets: {
      referenceImage: selection.referenceImage,
      referenceImages: selection.referenceImages,
      firstFrame: selection.firstFrame,
      lastFrame: selection.lastFrame,
      referenceAudio: selection.referenceAudio,
      scriptPath: selection.scriptPath,
    },
    bundleId: selection.bundleId,
    target: selection.target,
    unknownIds,
  };
}

/** bundle 提供默认，显式传参覆盖；空数组视为"未提供"，不能吃掉 bundle 默认 */
export function expandBundle(catalog: Catalog, selection: Selection): { selection: Selection; bundleId?: string; missing: string[] } {
  if (!selection.bundleId) return { selection, missing: [] };
  const bundle = catalog.bundles.get(selection.bundleId.trim().toUpperCase());
  if (!bundle) return { selection, missing: [selection.bundleId] };

  return {
    bundleId: bundle.id,
    missing: [],
    selection: {
      ...selection,
      actionId: selection.actionId ?? bundle.action,
      styleIds: selection.styleIds && selection.styleIds.length > 0 ? selection.styleIds : bundle.styles ?? [],
      specId: selection.specId ?? bundle.spec,
      paramId: selection.paramId ?? bundle.param,
      constraintIds:
        selection.constraintIds && selection.constraintIds.length > 0 ? selection.constraintIds : bundle.constraints ?? [],
    },
  };
}
