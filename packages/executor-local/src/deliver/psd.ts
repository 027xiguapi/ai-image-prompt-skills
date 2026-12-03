/**
 * PSD 输出：把逐层透明 PNG + LayerDoc 组装成可继续编辑的 PSD。
 *
 * 参考「袜子分层导出」的 sock-layered-psd：
 * - 每层单独栅格化，保留画布偏移；
 * - 层名用中文语义名，组保留层级；
 * - 透明边界按 alpha 裁切，但不改变绝对位置。
 *
 * ag-psd 在 Node 端可以直接吃 imageData，不需要 node-canvas。
 */
import sharp from "sharp";
import { readPsd, writePsdBuffer, type BlendMode, type Layer, type PixelData } from "ag-psd";
import type { LayerDoc, LayerNode } from "@milktea/kernel";

export interface PsdOptions {
  /** 逐层 PNG（layerId → bytes） */
  rasters: Map<string, Uint8Array>;
  /** 图层偏移覆盖（layerId → {left, top}），缺省用 bounds */
  offsets?: Map<string, { left: number; top: number }>;
  /** 整图预览，作为 PSD 合成图 */
  flat?: Uint8Array;
  /** 把组写成真正的 PSD 组（默认 true） */
  groups?: boolean;
}

export interface PsdWriteResult {
  buffer: Buffer;
  layerCount: number;
  names: string[];
  skipped: string[];
}

interface DecodedRaster {
  data: Buffer;
  width: number;
  height: number;
  left: number;
  top: number;
}

const BLEND_MAP: Record<string, BlendMode> = {
  "source-over": "normal",
  normal: "normal",
  multiply: "multiply",
  screen: "screen",
  overlay: "overlay",
  darken: "darken",
  lighten: "lighten",
  "color-dodge": "color dodge",
  "color-burn": "color burn",
  "hard-light": "hard light",
  "soft-light": "soft light",
  difference: "difference",
  exclusion: "exclusion",
  hue: "hue",
  saturation: "saturation",
  color: "color",
  luminosity: "luminosity",
  "source-atop": "normal",
  "source-in": "normal",
  "destination-over": "normal",
  xor: "normal",
};

function toBlendMode(value: string | undefined): BlendMode {
  return BLEND_MAP[String(value ?? "normal")] ?? "normal";
}

async function decodeRaster(data: Uint8Array, left: number, top: number): Promise<DecodedRaster | undefined> {
  const { data: raw, info } = await sharp(Buffer.from(data)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const width = info.width;
  const height = info.height;
  const channels = info.channels;
  if (!width || !height) return undefined;

  // 按 alpha 裁切，保留绝对位置
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = raw[(y * width + x) * channels + 3];
      if (alpha > 0) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return undefined;

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const cropped = Buffer.alloc(cropW * cropH * 4);
  for (let y = 0; y < cropH; y++) {
    const srcStart = ((minY + y) * width + minX) * channels;
    const dstStart = y * cropW * 4;
    if (channels === 4) {
      raw.copy(cropped, dstStart, srcStart, srcStart + cropW * 4);
    } else {
      for (let x = 0; x < cropW; x++) {
        const s = srcStart + x * channels;
        const d = dstStart + x * 4;
        cropped[d] = raw[s];
        cropped[d + 1] = raw[s + 1];
        cropped[d + 2] = raw[s + 2];
        cropped[d + 3] = 255;
      }
    }
  }

  return { data: cropped, width: cropW, height: cropH, left: left + minX, top: top + minY };
}

function pixelData(data: Buffer, width: number, height: number): PixelData {
  return { data: new Uint8ClampedArray(data), width, height };
}

function uniqueName(name: string, used: Set<string>): string {
  const base = name.trim() || "图层";
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let i = 2;
  while (used.has(`${base} ${i}`)) i++;
  const next = `${base} ${i}`;
  used.add(next);
  return next;
}

/**
 * 写 PSD。返回写入后的图层数与层名，供回读校验。
 */
export async function writeLayeredPsd(doc: LayerDoc, opts: PsdOptions): Promise<PsdWriteResult> {
  const offsetOf = (node: LayerNode): { left: number; top: number } => {
    const override = opts.offsets?.get(node.id);
    return override ?? { left: Math.round(node.bounds.x), top: Math.round(node.bounds.y) };
  };

  const used = new Set<string>();
  const names: string[] = [];
  const skipped: string[] = [];

  const build = async (nodes: LayerNode[]): Promise<Layer[]> => {
    const out: Layer[] = [];
    for (const node of [...nodes].sort((a, b) => a.z - b.z)) {
      const name = uniqueName(node.name, used);
      if (node.kind === "group") {
        if (opts.groups === false) {
          out.push(...(await build(node.children ?? [])));
          continue;
        }
        const start = names.length;
        const children = await build(node.children ?? []);
        if (!children.length) {
          used.delete(name);
          skipped.push(node.id);
          continue;
        }
        // PSD 回读顺序是「组名在前、子层在后」，这里保持一致
        names.splice(start, 0, name);
        out.push({
          name,
          children,
          opened: true,
          blendMode: node.blendMode ? toBlendMode(node.blendMode) : "pass through",
          opacity: Math.round((node.opacity ?? 1) * 255),
          hidden: node.visible === false,
          ...(node.effects ? { effectsOpen: true } : {}),
        });
        continue;
      }

      const png = opts.rasters.get(node.id);
      const { left, top } = offsetOf(node);
      const decoded = png ? await decodeRaster(png, left, top) : undefined;
      if (!decoded) {
        skipped.push(node.id);
        continue;
      }
      const layer: Layer = {
        name,
        left: decoded.left,
        top: decoded.top,
        right: decoded.left + decoded.width,
        bottom: decoded.top + decoded.height,
        imageData: pixelData(decoded.data, decoded.width, decoded.height),
        opacity: Math.round((node.opacity ?? 1) * 255),
        blendMode: toBlendMode(node.blendMode),
        hidden: node.visible === false,
        ...(node.locked ? { transparencyProtected: true } : {}),
      };
      out.push(layer);
      names.push(name);
    }
    return out;
  };

  const children = await build(doc.layers ?? []);
  if (!children.length) throw new Error("PSD 没有可写入的图层");

  let composite: PixelData | undefined;
  if (opts.flat) {
    const decoded = await sharp(Buffer.from(opts.flat)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    if (decoded.info.width === doc.width && decoded.info.height === doc.height) {
      composite = pixelData(decoded.data, decoded.info.width, decoded.info.height);
    }
  }

  const buffer = writePsdBuffer(
    {
      width: Math.round(doc.width),
      height: Math.round(doc.height),
      channels: 4,
      bitsPerChannel: 8,
      colorMode: 3,
      children,
      ...(composite ? { imageData: composite } : {}),
    },
    { noBackground: true, generateThumbnail: false },
  );

  return { buffer: Buffer.from(buffer), layerCount: names.length, names, skipped };
}

/** 回读校验：层数、层名、隐藏状态。只读结构，不解码像素。 */
export function inspectPsd(buffer: Uint8Array): { width: number; height: number; names: string[]; groups: number; layers: number } {
  const psd = readPsd(Buffer.from(buffer), { skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true });
  const names: string[] = [];
  let groups = 0;
  let layers = 0;
  const walk = (nodes: Layer[] | undefined): void => {
    for (const node of nodes ?? []) {
      names.push(node.name ?? "");
      if (node.children?.length) {
        groups += 1;
        walk(node.children);
      } else {
        layers += 1;
      }
    }
  };
  walk(psd.children);
  return { width: psd.width, height: psd.height, names, groups, layers };
}
