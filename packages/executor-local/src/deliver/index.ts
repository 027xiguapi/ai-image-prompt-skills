/**
 * 交付编排：LayerDoc + 逐层 PNG + 整图预览 → PSD / SVG / PNG / manifest / zip。
 *
 * 顺序和参考 skill 一致：
 *   1. 校验输入（缺层、缺 PNG、格式不支持直接拒绝）
 *   2. 重新合成并与整图比对（不通过就失败）
 *   3. 写 PSD / SVG
 *   4. 回读 PSD 校验层数、层名、尺寸
 *   5. 打交付包
 */
import {
  DeliveryError,
  findLayer,
  flattenLayers,
  leafLayers,
  planDeliver,
  type DeliveryInput,
  type DeliveryLayerRecord,
  type DeliveryManifest,
  type DeliveryResult,
  type Issue,
  type LayerDoc,
  type LayerNode,
} from "@milktea/kernel";
import { buildLayeredSvg } from "./svg.ts";
import { inspectPsd, writeLayeredPsd } from "./psd.ts";
import { compositeLayers, verifyComposite } from "./verify.ts";
import { packageDelivery } from "./package.ts";

export interface DeliverOptions extends DeliveryInput {}

function psdWritableCount(nodes: LayerNode[], rasters: Map<string, Uint8Array>): number {
  let count = 0;
  for (const node of nodes) {
    if (node.kind === "group") {
      const children = psdWritableCount(node.children ?? [], rasters);
      if (children > 0) count += 1 + children;
    } else if (rasters.has(node.id)) {
      count += 1;
    }
  }
  return count;
}

/** 父级透明度（不含自身）；浏览器逐层渲染时已把自身透明度归 1 */
function parentOpacityMap(doc: LayerDoc): Map<string, number> {
  const map = new Map<string, number>();
  const walk = (nodes: LayerNode[], parent: number): void => {
    for (const node of nodes) {
      map.set(node.id, parent);
      const opacity = Number.isFinite(node.opacity) ? node.opacity : 1;
      if (node.children?.length) walk(node.children, parent * opacity);
    }
  };
  walk(doc.layers ?? [], 1);
  return map;
}

function textFonts(doc: LayerDoc): string[] {
  const fonts = new Set<string>();
  const walk = (nodes: LayerNode[]): void => {
    for (const node of nodes) {
      if (node.kind === "text" && node.text?.fontFamily) fonts.add(node.text.fontFamily);
      if (node.children?.length) walk(node.children);
    }
  };
  walk(doc.layers ?? []);
  return [...fonts];
}

function layerRecords(doc: LayerDoc): DeliveryLayerRecord[] {
  return flattenLayers(doc, { includeGroups: true }).map(({ node, path }) => ({
    id: node.id,
    name: node.name,
    role: node.role,
    visible: node.visible !== false,
    bounds: node.bounds,
    fidelity: doc.meta.fidelity,
    groupPath: path.slice(0, -1),
  }));
}

/**
 * 执行交付。strict 默认 true：任一校验失败就抛 DeliveryError，不产出"看起来成功"的包。
 */
export async function deliver(input: DeliverOptions): Promise<DeliveryResult> {
  const plan = planDeliver(input);
  const doc = plan.doc;
  const formats = plan.formats;
  const strict = input.strict !== false;
  const issues: Issue[] = [...plan.issues];

  const rasters = new Map<string, Uint8Array>();
  const offsets = new Map<string, { left: number; top: number }>();
  for (const raster of input.rasters ?? []) {
    rasters.set(raster.layerId, raster.data);
    const node = findLayer(doc, raster.layerId);
    offsets.set(raster.layerId, {
      left: raster.left ?? node?.bounds.x ?? 0,
      top: raster.top ?? node?.bounds.y ?? 0,
    });
  }

  const fragments = new Map<string, string>();
  for (const fragment of input.fragments ?? []) fragments.set(fragment.layerId, fragment.svg);

  const parentOpacity = parentOpacityMap(doc);
  const visibleLeaves = leafLayers(doc).filter((item) => item.visible);
  const verifyLayers = visibleLeaves
    .map((item) => {
      const data = rasters.get(item.node.id);
      if (!data) return undefined;
      const offset = offsets.get(item.node.id) ?? { left: item.node.bounds.x, top: item.node.bounds.y };
      return { data, left: offset.left, top: offset.top, opacity: parentOpacity.get(item.node.id) ?? 1, ...(item.node.blendMode ? { blend: item.node.blendMode } : {}) };
    })
    .filter((item): item is { data: Uint8Array; left: number; top: number; opacity: number; blend?: string } => Boolean(item));

  const missing = visibleLeaves.filter((item) => !rasters.has(item.node.id)).map((item) => item.node.id);
  if (missing.length) {
    issues.push({ level: "warn", code: "DELIVER_MISSING_RASTER", message: `以下可见层没有 PNG，已跳过：${missing.join(", ")}` });
  }

  // 1. 合成校验
  const verify = await verifyComposite(doc, verifyLayers, {
    flat: input.flat,
    tolerance: input.tolerance,
  });
  const checks: DeliveryManifest["checks"] = [
    {
      kind: "composite",
      method: "pixel-diff",
      threshold: input.tolerance?.maxChannelDiff ?? 0,
      result: !verify.compared ? "skip" : verify.ok ? "pass" : "fail",
      ...(verify.reason ? { detail: verify.reason } : {}),
    },
  ];
  if (verify.compared && !verify.ok) {
    issues.push({ level: "error", code: "DELIVER_COMPOSITE", message: `合成校验失败：${verify.reason ?? "像素不一致"}` });
  }

  // 2. 预览图：优先用外部 flat，否则用分层合成图
  const preview = input.flat ?? (await compositeLayers({
    width: doc.width,
    height: doc.height,
    background: doc.background,
    layers: verifyLayers,
  }));

  const files: Record<string, Uint8Array> = {};

  // 3. SVG
  if (formats.includes("svg")) {
    const svg = buildLayeredSvg(doc, {
      fragments,
      rasterData: new Map([...rasters].map(([id, data]) => [id, { data, mime: "image/png" }])),
    });
    files[`${plan.baseName}.svg`] = new TextEncoder().encode(svg);

    const missingIds = leafLayers(doc)
      .filter((item) => item.visible)
      .filter((item) => !svg.includes(`id="${item.node.id}"`))
      .map((item) => item.node.id);
    checks.push({
      kind: "svg-roundtrip",
      method: "structure",
      result: missingIds.length ? "fail" : "pass",
      ...(missingIds.length ? { detail: `SVG 缺少图层：${missingIds.join(", ")}` } : {}),
    });
    if (missingIds.length) {
      issues.push({ level: "error", code: "DELIVER_SVG_LAYER", message: `SVG 缺少图层：${missingIds.join(", ")}` });
    }
  }

  // 4. PSD
  if (formats.includes("psd")) {
    const psd = await writeLayeredPsd(doc, { rasters, offsets, flat: preview });
    files[`${plan.baseName}.psd`] = new Uint8Array(psd.buffer);

    const readback = inspectPsd(psd.buffer);
    const expected = psdWritableCount(doc.layers ?? [], rasters);
    const namesMatch = readback.names.length === psd.names.length && readback.names.every((name, i) => name === psd.names[i]);
    const sizeMatch = readback.width === Math.round(doc.width) && readback.height === Math.round(doc.height);
    const ok = namesMatch && sizeMatch && readback.names.length === expected;
    checks.push({
      kind: "psd-roundtrip",
      method: "read-back",
      result: ok ? "pass" : "fail",
      detail: ok
        ? `${readback.layers} 层 + ${readback.groups} 组`
        : `回读 ${readback.width}×${readback.height}，层名 ${namesMatch ? "一致" : "不一致"}，层数 ${readback.names.length}/${expected}`,
    });
    if (!ok) {
      issues.push({ level: "error", code: "DELIVER_PSD_ROUNDTRIP", message: "PSD 回读校验失败" });
    }
    if (psd.skipped.length) {
      issues.push({ level: "warn", code: "DELIVER_PSD_SKIP", message: `PSD 跳过无像素层：${psd.skipped.join(", ")}` });
    }
  }

  // 5. 其他文件
  if (formats.includes("png")) files[`${plan.baseName}-preview.png`] = new Uint8Array(preview);
  if (formats.includes("json")) files["source.mfdesign.json"] = new TextEncoder().encode(JSON.stringify(doc, null, 2));
  files["history.json"] = new TextEncoder().encode(JSON.stringify(input.history ?? [], null, 2));
  files["preview.png"] = new Uint8Array(preview);
  if (verify.proof) files["proof.png"] = new Uint8Array(verify.proof);

  checks.push({ kind: "layer-count", method: "manifest", result: leafLayers(doc).length ? "pass" : "fail" });

  const manifest: DeliveryManifest = {
    version: "1.0",
    package: { name: plan.name, version: plan.version, baseName: plan.baseName },
    source: {
      designId: doc.id,
      ...(doc.name ? { name: doc.name } : {}),
      fidelity: doc.meta.fidelity,
      generator: doc.meta.generator,
    },
    canvas: {
      width: Math.round(doc.width),
      height: Math.round(doc.height),
      ...(doc.background ? { background: doc.background } : {}),
      origin: doc.origin ?? { x: 0, y: 0 },
    },
    formats,
    layers: layerRecords(doc),
    fonts: textFonts(doc).map((family) => ({ family, embedded: false })),
    files: [...Object.keys(files), "manifest.json"],
    checks,
    issues,
    generatedAt: new Date().toISOString(),
    generator: doc.meta.generator,
  };

  const error = issues.find((item) => item.level === "error");
  if (error && strict) {
    throw new DeliveryError(error.code, error.message, issues);
  }

  files["manifest.json"] = new TextEncoder().encode(JSON.stringify(manifest, null, 2));
  const zip = packageDelivery({ files });
  return { manifest, files, zip: new Uint8Array(zip), ok: !error };
}

export { buildLayeredSvg } from "./svg.ts";
export { writeLayeredPsd, inspectPsd } from "./psd.ts";
export { compositeLayers, compareImages, verifyComposite } from "./verify.ts";
export { packageDelivery } from "./package.ts";
