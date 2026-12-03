"use client";

/**
 * PSD 导入：把每个可见图层栅格化后放回画板。
 *
 * 编辑器页面和「PSD 分层演示」共用这一份逻辑，避免两处行为漂移。
 */
import type { Editor } from "@ydesign/core";
import { parsePsdLayers } from "./psd";
import { addImageFromUrl, commit, setArtboard, uploadDataUrl } from "./engine";

export interface ImportPsdResult {
  layers: number;
  skipped: number;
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

  editor.objectsHandler.clear();
  setArtboard(editor, parsed.width, parsed.height);

  let done = 0;
  const batch = 4;
  // psd.layers 从上到下；先加底层，避免背景层盖住内容
  const ordered = [...parsed.layers].reverse();
  for (let i = 0; i < ordered.length; i += batch) {
    await Promise.all(
      ordered.slice(i, i + batch).map(async (layer) => {
        const up = await uploadDataUrl(layer.dataUrl, `PSD · ${layer.name}`);
        const img = await addImageFromUrl(editor, up.url, layer.name, { left: layer.left, top: layer.top, width: layer.width });
        img.set({ opacity: layer.opacity });
        done += 1;
        onProgress?.(`PSD 图层 ${done}/${parsed.layers.length}`);
      }),
    );
  }
  commit(editor, "add");
  return { layers: parsed.layers.length, skipped: parsed.skipped };
}
