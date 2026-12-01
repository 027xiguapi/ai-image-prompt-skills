import type { CanvasDoc, Timeline } from "@/lib/types";

/** 画布 → 时间轴：按 z 顺序把带动作 / 素材的图层铺成镜头 */
export function canvasToTimeline(doc: CanvasDoc): Timeline {
  let cursor = 0;
  const shots = [...doc.layers]
    .sort((a, b) => a.z - b.z)
    .filter((l) => l.actionId || l.assetId)
    .map((l, i) => {
      const dur = l.durationSec || 2;
      const shot = {
        id: `shot-${i + 1}`,
        startSec: cursor,
        durationSec: dur,
        actionId: l.actionId || "A-001",
        target: l.actionId === "VA-008" ? "comfyui" : "seedance",
        firstFrame: l.assetId,
      };
      cursor += dur;
      return shot;
    });
  return { version: 1, id: `tl-${Date.now().toString(36)}`, fps: doc.fps || 24, shots, canvasId: doc.id };
}
