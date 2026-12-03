"use client";

/**
 * PSD 导入（基础版）：用 @webtoon/psd（MIT）把可见图层栅格化。
 * 不保留 PSD 文本/智能对象/图层样式，只还原位置、尺寸、透明度和像素。
 */
import Psd from "@webtoon/psd";

export interface ParsedPsdLayer {
  name: string;
  left: number;
  top: number;
  width: number;
  height: number;
  opacity: number;
  dataUrl: string;
}

/** 全透明图层直接丢掉：PSD 里大量空层，导进画布只会拖慢渲染 */
function isBlank(rgba: Uint8ClampedArray, pixels: number): boolean {
  for (let i = 3; i < pixels * 4; i += 4) {
    if (rgba[i] !== 0) return false;
  }
  return true;
}

export async function parsePsdLayers(
  file: File,
  onProgress?: (done: number, total: number, name: string) => void,
  /** 0 = 不限层数（默认）。传正数才会截断。 */
  maxLayers = 0,
): Promise<{ width: number; height: number; layers: ParsedPsdLayer[]; skipped: number; blank: number }> {
  const psd = Psd.parse(await file.arrayBuffer());
  const all = psd.layers.filter((layer) => !layer.isHidden && layer.width > 0 && layer.height > 0);
  const visible = maxLayers > 0 ? all.slice(0, maxLayers) : all;
  const layers: ParsedPsdLayer[] = [];
  let blank = 0;

  for (let i = 0; i < visible.length; i++) {
    const layer = visible[i];
    onProgress?.(i, visible.length, layer.name);
    let rgba: Uint8ClampedArray;
    try {
      rgba = await layer.composite();
    } catch {
      continue;
    }
    if (!rgba || rgba.length < layer.width * layer.height * 4) continue;
    if (isBlank(rgba, layer.width * layer.height)) {
      blank += 1;
      continue;
    }

    const canvas = document.createElement("canvas");
    canvas.width = layer.width;
    canvas.height = layer.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) continue;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), layer.width, layer.height), 0, 0);
    layers.push({
      name: layer.name || `图层 ${i + 1}`,
      left: layer.left,
      top: layer.top,
      width: layer.width,
      height: layer.height,
      opacity: typeof layer.composedOpacity === "number" ? layer.composedOpacity : 1,
      dataUrl: canvas.toDataURL("image/png"),
    });
    onProgress?.(i + 1, visible.length, layer.name);
  }

  return {
    width: psd.width,
    height: psd.height,
    layers,
    skipped: Math.max(0, all.length - visible.length),
    blank,
  };
}
