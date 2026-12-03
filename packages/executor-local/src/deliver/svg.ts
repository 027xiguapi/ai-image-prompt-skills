/**
 * 分层 SVG 输出：每个图层一个命名 <g>，保留 Fabric / 外部传入的 SVG 片段。
 *
 * 参考「袜子分层导出」的 sock-layered-svg：
 * - 保留路径、色值、坐标和裁切；
 * - 图层名写进 inkscape:label，Inkscape / Figma 导入后能单独开关；
 * - 不重绘、不猜风格，只做封装和坐标对齐。
 */
import type { LayerDoc, LayerNode } from "@milktea/kernel";

export interface LayeredSvgOptions {
  /** 逐层 SVG 片段（layerId → svg） */
  fragments?: Map<string, string>;
  /** 逐层 PNG，用于没有矢量片段的图片层 */
  rasterData?: Map<string, { data: Uint8Array; mime?: string }>;
  /** 是否包含隐藏图层（默认 true，交付物应保留） */
  includeHidden?: boolean;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function num(value: number): string {
  return Number.isFinite(value) ? String(Math.round(value * 1000) / 1000) : "0";
}

function attrs(node: LayerNode, extra: Record<string, string> = {}): string {
  const parts: Array<[string, string]> = [
    ["id", node.id],
    ["data-role", node.role],
    ["data-name", node.name],
    ["inkscape:groupmode", "layer"],
    ["inkscape:label", node.name],
  ];
  for (const [key, value] of Object.entries(extra)) parts.push([key, value]);
  return parts.map(([k, v]) => `${k}="${escapeXml(v)}"`).join(" ");
}

function textSvg(node: LayerNode, origin: { x: number; y: number }): string {
  const text = node.text;
  if (!text?.content) return "";
  const size = text.fontSize || 16;
  const x = origin.x + node.bounds.x;
  const y = origin.y + node.bounds.y + size;
  const anchor = text.align === "center" ? "middle" : text.align === "right" ? "end" : "start";
  const tx = text.align === "center" ? x + node.bounds.width / 2 : text.align === "right" ? x + node.bounds.width : x;
  const family = escapeXml(text.fontFamily || "sans-serif");
  const weight = text.fontWeight ? ` font-weight="${escapeXml(String(text.fontWeight))}"` : "";
  const style = text.fontStyle ? ` font-style="${escapeXml(text.fontStyle)}"` : "";
  const lines = String(text.content).split("\n");
  const tspans = lines
    .map((line, i) => `<tspan x="${num(tx)}" dy="${i === 0 ? 0 : num(size * (text.lineHeight ?? 1.2))}">${escapeXml(line)}</tspan>`)
    .join("");
  return `<text x="${num(tx)}" y="${num(y)}" font-family="${family}" font-size="${num(size)}" fill="${escapeXml(text.fill || "#000000")}" text-anchor="${anchor}"${weight}${style}>${tspans}</text>`;
}

function imageSvg(node: LayerNode, origin: { x: number; y: number }, data?: { data: Uint8Array; mime?: string }): string {
  if (!data) return "";
  const mime = data.mime ?? "image/png";
  const b64 = Buffer.from(data.data).toString("base64");
  return `<image x="${num(origin.x + node.bounds.x)}" y="${num(origin.y + node.bounds.y)}" width="${num(node.bounds.width)}" height="${num(node.bounds.height)}" preserveAspectRatio="none" href="data:${mime};base64,${b64}" xlink:href="data:${mime};base64,${b64}"/>`;
}

function layerBody(node: LayerNode, opts: LayeredSvgOptions, origin: { x: number; y: number }): string {
  // 图片优先用内嵌的逐层 PNG：Fabric 的 toSVG() 可能引用 blob/接口 URL，离开应用就失效。
  if (node.kind === "image") {
    const raster = opts.rasterData?.get(node.id);
    if (raster) return imageSvg(node, origin, raster);
  }
  const fragment = opts.fragments?.get(node.id) ?? node.vector?.svg;
  if (fragment && fragment.trim()) return fragment;
  if (node.kind === "text") return textSvg(node, origin);
  if (node.kind === "image") return imageSvg(node, origin, opts.rasterData?.get(node.id));
  return "";
}

function renderNode(node: LayerNode, opts: LayeredSvgOptions, origin: { x: number; y: number }): string {
  const hidden = node.visible === false && opts.includeHidden === false;
  if (hidden) return "";
  const extra: Record<string, string> = {};
  if (node.visible === false) extra.style = "display:none";
  if (typeof node.opacity === "number" && node.opacity < 1) extra.opacity = num(node.opacity);

  if (node.kind === "group") {
    const fragment = opts.fragments?.get(node.id);
    if (fragment && fragment.trim()) {
      return `<g ${attrs(node, extra)}>\n${fragment}\n</g>`;
    }
    const children = [...(node.children ?? [])]
      .sort((a, b) => a.z - b.z)
      .map((child) => renderNode(child, opts, origin))
      .filter(Boolean)
      .join("\n");
    if (!children) return "";
    return `<g ${attrs(node, extra)}>\n${children}\n</g>`;
  }

  const body = layerBody(node, opts, origin);
  if (!body) return "";
  return `<g ${attrs(node, extra)}>\n${body}\n</g>`;
}

/** 生成可交付的分层 SVG；viewBox 对应画板，坐标沿用源稿 */
export function buildLayeredSvg(doc: LayerDoc, opts: LayeredSvgOptions = {}): string {
  const origin = doc.origin ?? { x: 0, y: 0 };
  const width = Math.max(1, Math.round(doc.width));
  const height = Math.max(1, Math.round(doc.height));
  const layers = [...(doc.layers ?? [])]
    .sort((a, b) => a.z - b.z)
    .map((node) => renderNode(node, opts, origin))
    .filter(Boolean)
    .join("\n");
  const background = doc.background
    ? `<rect id="canvas-background" data-role="background" x="${num(origin.x)}" y="${num(origin.y)}" width="${width}" height="${height}" fill="${escapeXml(doc.background)}"/>`
    : "";
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${width}" height="${height}" viewBox="${num(origin.x)} ${num(origin.y)} ${width} ${height}">`,
    `<title>${escapeXml(doc.name ?? doc.id)}</title>`,
    background,
    layers,
    "</svg>",
    "",
  ]
    .filter((line) => line !== "")
    .join("\n");
}
