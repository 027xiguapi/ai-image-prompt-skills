/**
 * 时间轴 IR：把「多条视频/图片片段」变成可校验、可编译的帧计划。
 *
 * 借鉴 dsh-drawai 的帧序列与 ComfyUI 本地动画闭环：
 * 画布里画的是镜头，落到执行侧必须变成确定的帧区间与请求序列。
 */
import type { Issue } from "./types.ts";

export interface TimelineShot {
  id: string;
  /** 该镜头从第几秒开始 */
  startSec: number;
  /** 持续多少秒 */
  durationSec: number;
  /** 生成该镜头的动作编号，例如 VA-002 / VA-008 */
  actionId: string;
  /** 执行目标，缺省由能力表校验后再定 */
  target?: string;
  params?: Record<string, unknown>;
  /** 首帧 / 尾帧素材 id 或路径 */
  firstFrame?: string;
  lastFrame?: string;
  /** 直接引用画廊里的现成素材（不再生成） */
  assetId?: string;
  note?: string;
}

export interface ShotTransition {
  /** 接在哪个镜头之后 */
  after: string;
  type: "cut" | "crossfade" | "wipe";
  durationSec?: number;
}

export interface Timeline {
  version: 1;
  id: string;
  fps: number;
  /** 总时长；不给就由镜头推导 */
  durationSec?: number;
  shots: TimelineShot[];
  transitions?: ShotTransition[];
  /** 画布文档 id，便于回溯是从哪张画布编出来的 */
  canvasId?: string;
}

export interface FramePlan {
  shotId: string;
  actionId: string;
  target?: string;
  fromFrame: number;
  toFrame: number;
  frameCount: number;
  /** 秒为单位的区间，方便对上游模型解释 */
  startSec: number;
  endSec: number;
}

export interface TimelinePlan {
  ok: boolean;
  issues: Issue[];
  fps: number;
  totalFrames: number;
  durationSec: number;
  frames: FramePlan[];
  warnings: Issue[];
}

export const MIN_FPS = 1;
export const MAX_FPS = 120;

export function validateTimeline(t: Timeline): Issue[] {
  const issues: Issue[] = [];
  const seen = new Set<string>();

  if (!Number.isFinite(t.fps) || t.fps < MIN_FPS || t.fps > MAX_FPS) {
    issues.push({ level: "error", code: "TIMELINE_FPS", message: `fps 必须在 ${MIN_FPS}-${MAX_FPS} 之间，当前 ${t.fps}` });
  }
  if (!t.shots.length) {
    issues.push({ level: "error", code: "TIMELINE_EMPTY", message: "时间轴至少需要一个镜头" });
    return issues;
  }

  for (const shot of t.shots) {
    if (seen.has(shot.id)) {
      issues.push({ level: "error", code: "TIMELINE_DUPLICATE", message: `镜头 id 重复: ${shot.id}` });
    }
    seen.add(shot.id);
    if (!Number.isFinite(shot.startSec) || shot.startSec < 0) {
      issues.push({ level: "error", code: "TIMELINE_START", message: `镜头 ${shot.id} 起点非法: ${shot.startSec}` });
    }
    if (!Number.isFinite(shot.durationSec) || shot.durationSec <= 0) {
      issues.push({ level: "error", code: "TIMELINE_DURATION", message: `镜头 ${shot.id} 时长必须大于 0` });
    }
    if (!shot.actionId) {
      issues.push({ level: "error", code: "TIMELINE_ACTION", message: `镜头 ${shot.id} 缺 actionId` });
    }
    if (shot.assetId && (shot.firstFrame || shot.lastFrame)) {
      issues.push({ level: "warn", code: "TIMELINE_ASSET_CONFLICT", message: `镜头 ${shot.id} 同时给了 assetId 和首尾帧，按现成素材处理` });
    }
  }

  // 重叠是硬错误，空隙是提示（剪辑里可以留黑）
  const sorted = [...t.shots].sort((a, b) => a.startSec - b.startSec);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    const prevEnd = prev.startSec + prev.durationSec;
    if (cur.startSec + 1e-6 < prevEnd) {
      issues.push({
        level: "error",
        code: "TIMELINE_OVERLAP",
        message: `镜头 ${cur.id} 与 ${prev.id} 时间重叠`,
        detail: `${prev.id} 结束于 ${round(prevEnd)}s，${cur.id} 从 ${cur.startSec}s 开始`,
      });
    } else if (cur.startSec - prevEnd > 1e-6) {
      issues.push({
        level: "warn",
        code: "TIMELINE_GAP",
        message: `镜头之间存在 ${round(cur.startSec - prevEnd)}s 空隙，剪辑侧会留黑`,
      });
    }
  }

  for (const tr of t.transitions ?? []) {
    if (!seen.has(tr.after)) {
      issues.push({ level: "error", code: "TIMELINE_TRANSITION", message: `转场挂在未知镜头 ${tr.after} 上` });
    }
    if (tr.durationSec !== undefined && tr.durationSec < 0) {
      issues.push({ level: "error", code: "TIMELINE_TRANSITION", message: `转场时长不能为负: ${tr.after}` });
    }
  }

  if (t.durationSec !== undefined && t.durationSec < timelineEnd(t) - 1e-6) {
    issues.push({ level: "warn", code: "TIMELINE_TRUNCATED", message: `声明总时长 ${t.durationSec}s 小于镜头实际结束 ${round(timelineEnd(t))}s` });
  }

  return issues;
}

/** 编译成帧计划：逐镜头算绝对帧号，便于 ComfyUI / ffmpeg 直接消费 */
export function compileTimeline(t: Timeline): TimelinePlan {
  const issues = validateTimeline(t);
  const hasError = issues.some((i) => i.level === "error");
  const fps = Number.isFinite(t.fps) ? t.fps : 24;
  const warnings = issues.filter((i) => i.level === "warn");

  const frames: FramePlan[] = hasError
    ? []
    : [...t.shots]
        .sort((a, b) => a.startSec - b.startSec)
        .map((shot) => {
          const startSec = shot.startSec;
          const endSec = shot.startSec + shot.durationSec;
          const fromFrame = Math.round(startSec * fps);
          const toFrame = Math.max(fromFrame + 1, Math.round(endSec * fps));
          return {
            shotId: shot.id,
            actionId: shot.actionId,
            ...(shot.target ? { target: shot.target } : {}),
            fromFrame,
            toFrame,
            frameCount: toFrame - fromFrame,
            startSec,
            endSec,
          };
        });

  const totalFrames = frames.length ? frames[frames.length - 1].toFrame : 0;
  return {
    ok: !hasError,
    issues,
    fps,
    totalFrames,
    durationSec: t.durationSec ?? round(totalFrames / fps),
    frames,
    warnings,
  };
}

/** 由多个镜头反推一份时间轴（画布里按图层顺序铺开时用） */
export function buildTimeline(input: {
  id?: string;
  fps?: number;
  shots: Array<Omit<TimelineShot, "startSec" | "durationSec"> & { durationSec?: number; startSec?: number }>;
  canvasId?: string;
}): Timeline {
  let cursor = 0;
  const shots: TimelineShot[] = input.shots.map((shot, i) => {
    const durationSec = shot.durationSec ?? 2;
    const startSec = shot.startSec ?? cursor;
    cursor = Math.max(cursor, startSec + durationSec);
    return { ...shot, id: shot.id || `shot-${i + 1}`, startSec, durationSec } as TimelineShot;
  });
  return {
    version: 1,
    id: input.id ?? `tl-${Date.now().toString(36)}`,
    fps: input.fps ?? 24,
    shots,
    ...(input.canvasId ? { canvasId: input.canvasId } : {}),
  };
}

function timelineEnd(t: Timeline): number {
  return t.shots.reduce((max, s) => Math.max(max, s.startSec + s.durationSec), 0);
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
