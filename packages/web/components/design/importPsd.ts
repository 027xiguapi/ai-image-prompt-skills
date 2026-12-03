"use client";

/**
 * PSD 导入：把每个可见图层栅格化后放回画板。
 *
 * 两条来源共用同一段落位逻辑：
 *   1. importPsdFile     —— 用户上传的 .psd，逐层上传图库后落位
 *   2. importPsdManifest —— 预烘焙的示例（public/psd/<name>/manifest.json），
 *      图片是稳定静态路径，不碰图库，打开即用
 *
 * 编辑器页面和「PSD 分层演示」共用这一份逻辑，避免两处行为漂移。
 */
import type { Editor } from "@ydesign/core";
import { parsePsdLayers } from "./psd";
import { addImageFromUrl, commit, setArtboard, uploadDataUrl } from "./engine";

export interface ImportPsdResult {
  layers: number;
  skipped: number;
  blank: number;
}

export interface PsdManifestLayer {
  name: string;
  left: number;
  top: number;
  width: number;
  height: number;
  opacity: number;
  src: string;
}

export interface PsdManifest {
  version: number;
  source?: string;
  width: number;
  height: number;
  layers: PsdManifestLayer[];
}

/** 图片已就绪、只差落到画板上的图层 */
type PlaceableLayer = Pick<PsdManifestLayer, "name" | "left" | "top" | "width" | "opacity" | "src">;

const UPLOAD_BATCH = 6;
const PLACE_BATCH = 6;

/** 把一组「已就绪的图片 URL」按 PSD 顺序落到画板上 */
async function placeLayers(
  editor: Editor,
  width: number,
  height: number,
  layers: PlaceableLayer[],
  onProgress?: (message: string) => void,
): Promise<void> {
  editor.objectsHandler.clear();
  setArtboard(editor, width, height);

  let done = 0;
  // psd.layers 从上到下；先加底层，避免背景层盖住内容
  const ordered = [...layers].reverse();
  for (let i = 0; i < ordered.length; i += PLACE_BATCH) {
    await Promise.all(
      ordered.slice(i, i + PLACE_BATCH).map(async (layer) => {
        const img = await addImageFromUrl(editor, layer.src, layer.name, { left: layer.left, top: layer.top, width: layer.width });
        img.set({ opacity: layer.opacity });
        done += 1;
        onProgress?.(`PSD 图层 ${done}/${layers.length}`);
      }),
    );
  }
  commit(editor, "add");
}

export async function importPsdFile(
  editor: Editor,
  file: File,
  onProgress?: (message: string) => void,
): Promise<ImportPsdResult> {
  onProgress?.("解析 PSD…");
  const parsed = await parsePsdLayers(file, (done, total, layerName) => {
    onProgress?.(`解析 PSD ${done}/${total} · ${layerName}`);
  });
  if (!parsed.layers.length) throw new Error("PSD 里没有可导入的可见图层");

  // 先把所有图层传完再落位：落位本身有并发，混着上传会互相抢带宽
  const ready: PlaceableLayer[] = [];
  for (let i = 0; i < parsed.layers.length; i += UPLOAD_BATCH) {
    const slice = parsed.layers.slice(i, i + UPLOAD_BATCH);
    const ups = await Promise.all(slice.map((layer) => uploadDataUrl(layer.dataUrl, `PSD · ${layer.name}`)));
    slice.forEach((layer, k) => {
      ready.push({ name: layer.name, left: layer.left, top: layer.top, width: layer.width, opacity: layer.opacity, src: ups[k].url });
    });
    onProgress?.(`上传图层 ${Math.min(i + UPLOAD_BATCH, parsed.layers.length)}/${parsed.layers.length}`);
  }

  await placeLayers(editor, parsed.width, parsed.height, ready, onProgress);
  return { layers: parsed.layers.length, skipped: parsed.skipped, blank: parsed.blank };
}

/** 从预烘焙的 manifest 建图：不下载 PSD、不解析、不上传图库 */
export async function importPsdManifest(
  editor: Editor,
  manifest: PsdManifest,
  onProgress?: (message: string) => void,
): Promise<ImportPsdResult> {
  if (!manifest.layers?.length) throw new Error("示例 PSD 没有可用的图层");
  await placeLayers(editor, manifest.width, manifest.height, manifest.layers, onProgress);
  return { layers: manifest.layers.length, skipped: 0, blank: 0 };
}

/** 读取同源目录下的 manifest，不存在则返回 null（调用方回退到直接下载 PSD） */
export async function loadPsdManifest(base: string): Promise<PsdManifest | null> {
  try {
    const res = await fetch(`${base}/manifest.json`, { cache: "no-cache" });
    if (!res.ok) return null;
    const json = (await res.json()) as PsdManifest;
    return json?.layers?.length ? json : null;
  } catch {
    return null;
  }
}
