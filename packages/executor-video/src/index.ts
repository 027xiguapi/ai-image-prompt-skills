/**
 * 本地白板讲解执行器（video → local-video）。
 *
 * 输入：编排层给的 payload（分镜路径 / 口播文本、画板配色、时长节奏、配音参数）
 * 输出：一条 mp4 + 字幕 srt + 分镜计划 json + 海报图
 *
 * 整个过程不联网、不调模型：帧是代码画的，配音是可选外挂，编码走本机 ffmpeg。
 * 执行器不认识编号，也不做规则判定——它只把 payload 变成文件。
 */
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { cpus } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import sharp from "sharp";
import type { Domain, ModelPayload } from "@mediaforge/kernel";
import { ExecutorError } from "@mediaforge/kernel";
import type { ExecuteContext, ExecutionResult, MediaExecutor, GeneratedAsset } from "@mediaforge/kernel";
import { normalizePalette } from "./palette.ts";
import { renderFrame, sceneHasBody } from "./frame.ts";
import {
  applyMode,
  estimateDuration,
  loadStoryboard,
  normalizeMode,
  resolveMotion,
  type Scene,
  type Storyboard,
  type VideoMode,
} from "./storyboard.ts";
import { composeTransition } from "./transition.ts";
import { formatIssues, lintStoryboard, storyboardStats } from "./lint.ts";
import { synthesize } from "./tts.ts";
import { concatAudio, encodeVideo, hasFfmpeg, makeSilence, padAudio, probeDuration } from "./encode.ts";

const SUPPORTED_TARGETS = new Set(["local-video", "whiteboard"]);

interface SceneTiming {
  scene: Scene;
  start: number;
  duration: number;
  audio?: string;
  audioSource?: string;
}

interface RenderOptions {
  width: number;
  height: number;
  fps: number;
  drawRatio: number;
  holdSec: number;
  leadSec: number;
  tailSec: number;
  subtitles: boolean;
  tts: string;
  voice: string;
  rate: string;
  outDir?: string;
  crf: number;
  preset: string;
  seed: number;
  maxScenes: number;
  mode: VideoMode;
  /** 页与页之间的转场时长（秒）；0 = 全硬切 */
  transitionSec: number;
}

function num(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function stamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function srtTime(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const rest = ms % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(rest).padStart(3, "0")}`;
}

/** 口播切字幕：按标点切成短句，再按字数分配时间，保证一句一行看得清 */
function captionCues(text: string, start: number, duration: number): Array<{ start: number; end: number; text: string }> {
  const pieces = String(text ?? "")
    .split(/(?<=[。！？!?；;，,])/)
    .map((s) => s.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let buffer = "";
  for (const piece of pieces) {
    if (buffer && [...buffer].length + [...piece].length > 18) {
      chunks.push(buffer);
      buffer = piece;
    } else buffer += piece;
  }
  if (buffer) chunks.push(buffer);
  const total = chunks.reduce((sum, c) => sum + [...c].length, 0) || 1;
  let cursor = start;
  return chunks.map((chunk) => {
    const span = (duration * [...chunk].length) / total;
    const cue = { start: cursor, end: cursor + span, text: chunk };
    cursor += span;
    return cue;
  });
}

async function mapLimit<T, R>(items: T[], limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

export class LocalVideoExecutor implements MediaExecutor {
  id = "local-video";

  accepts(domain: Domain, target: string): boolean {
    return domain === "video" && SUPPORTED_TARGETS.has(target);
  }

  async execute(payload: ModelPayload, ctx?: ExecuteContext): Promise<ExecutionResult> {
    const started = Date.now();
    const p = payload.params ?? {};
    const verbose = process.env.MEDIAFORGE_VIDEO_VERBOSE === "1";
    const log = (msg: string) => {
      if (verbose) process.stderr.write(`[local-video] ${msg}\n`);
    };

    const storyboard = resolveMotion(
      applyMode(
        await loadStoryboard(
          typeof p.script === "string" ? p.script : undefined,
          typeof p.narration === "string" ? p.narration : payload.positive,
        ),
        normalizeMode(p.mode),
      ),
    );
    if (!storyboard.scenes.length) throw new ExecutorError("BAD_CONFIG", "分镜稿里没有场景");

    // 先体检再渲染：注定挤成墙的稿子，画出来再改就贵了
    const lint = lintStoryboard(storyboard);
    if (lint.length > 0) process.stderr.write(`[local-video] 分镜体检\n${formatIssues(lint)}\n`);
    const stats = storyboardStats(storyboard);

    const mode = normalizeMode(p.mode);
    const options: RenderOptions = {
      width: Math.round(num(p.width, 1080)),
      height: Math.round(num(p.height, 1920)),
      fps: Math.round(num(p.fps, 12)),
      drawRatio: Math.min(0.95, Math.max(0.25, num(p.drawRatio, 0.55))),
      holdSec: Math.max(0, num(p.holdSec, 0.4)),
      leadSec: Math.max(0, num(p.leadSec, 0.5)),
      tailSec: Math.max(0, num(p.tailSec, 0.8)),
      subtitles: p.subtitles !== false,
      tts: typeof p.tts === "string" ? p.tts : "auto",
      voice: typeof p.voice === "string" ? p.voice : "zh-CN-XiaoxiaoNeural",
      rate: typeof p.rate === "string" ? p.rate : "+0%",
      outDir: typeof p.outDir === "string" ? p.outDir : undefined,
      crf: num(p.crf, 20),
      preset: typeof p.preset === "string" ? p.preset : "veryfast",
      seed: Math.round(num(p.seed, 20261201)),
      maxScenes: Math.round(num(p.maxScenes, 12)),
      mode,
      // 0 是有效值（全硬切），不能走 num 的 fallback
      transitionSec: p.transitionSec === 0 || p.transitionSec === "0" ? 0 : num(p.transitionSec, 0.45),
    };
    const palette = normalizePalette(p.palette);
    const scenes = storyboard.scenes.slice(0, options.maxScenes);

    if (!(await hasFfmpeg())) {
      throw new ExecutorError(
        "NO_FFMPEG",
        "找不到 ffmpeg：装到 PATH，或设 MEDIAFORGE_FFMPEG 指向可执行文件（npm i ffmpeg-static 也行）",
      );
    }

    const workRoot = options.outDir
      ? isAbsolute(options.outDir)
        ? options.outDir
        : resolve(process.cwd(), options.outDir)
      : resolve(process.cwd(), "out", `whiteboard-${stamp()}`);
    const framesDir = join(workRoot, "frames");
    const audioDir = join(workRoot, "audio");
    await rm(framesDir, { recursive: true, force: true });
    await mkdir(framesDir, { recursive: true });
    await mkdir(audioDir, { recursive: true });

    // —— 1. 逐句配音，量出每页真实时长
    const timings: SceneTiming[] = [];
    let ttsBackend = options.tts === "none" ? "none" : "pending";
    let ttsError: string | undefined;
    for (const [index, scene] of scenes.entries()) {
      if (ctx?.signal?.aborted) throw new ExecutorError("ABORTED", "渲染被中断");
      const audioPath = join(audioDir, `${scene.id || `p${index + 1}`}.mp3`);
      let audioDur: number | undefined;
      if (options.tts !== "none" && scene.narration.trim()) {
        const result = await synthesize({
          text: scene.narration,
          voice: storyboard.voice || options.voice,
          rate: options.rate,
          outPath: audioPath,
          backend: options.tts,
        });
        if (result.ok) {
          audioDur = await probeDuration(audioPath);
          ttsBackend = result.backend;
          log(`配音 ${scene.id}: ${audioDur?.toFixed(2)}s (${result.backend})`);
        } else {
          ttsError ??= result.error;
          ttsBackend = "none";
          log(`配音失败 ${scene.id}: ${result.error}`);
        }
      }
      timings.push({
        scene,
        start: 0,
        duration: Math.max(audioDur ? audioDur + options.holdSec : estimateDuration(scene.narration), 1.6),
        audio: audioDur ? audioPath : undefined,
        audioSource: audioDur ? ttsBackend : undefined,
      });
    }

    // 首尾留白，别一开口就画完
    if (timings.length > 0) {
      timings[0].duration += options.leadSec;
      timings[timings.length - 1].duration += options.tailSec;
    }
    let cursor = 0;
    for (const timing of timings) {
      timing.start = cursor;
      cursor += timing.duration;
    }
    const totalDuration = cursor;
    log(`共 ${timings.length} 页，总时长 ${totalDuration.toFixed(2)}s`);

    // —— 2. 逐帧渲染
    // 画面 = f(分镜, 进度, 镜头)，上一页的收尾帧单独缓存一份给转场用
    const sceneSeed = (index: number, scene: Scene) =>
      options.seed + index * 977 + (scene.id ? scene.id.length * 31 : 0);
    const sceneSvg = (scene: Scene, index: number, progress: number) =>
      renderFrame({
        scene,
        index,
        total: timings.length,
        progress,
        drawRatio: options.drawRatio,
        caption: scene.narration,
        docTitle: storyboard.title,
        palette,
        width: options.width,
        height: options.height,
        subtitle: options.subtitles,
        seed: sceneSeed(index, scene),
        mode: options.mode,
        camera: scene.camera,
      });

    const tailCache = new Map<number, string>();
    const tailFrame = (index: number) => {
      const cached = tailCache.get(index);
      if (cached) return cached;
      const svg = sceneSvg(timings[index].scene, index, 1);
      tailCache.set(index, svg);
      return svg;
    };
    // 第 0 页之前没有画面：从纸面淡入，别一上来就硬闪
    const blank = `<svg xmlns="http://www.w3.org/2000/svg" width="${options.width}" height="${options.height}" viewBox="0 0 ${options.width} ${options.height}"><rect width="${options.width}" height="${options.height}" fill="${palette.paper}"/></svg>`;

    const totalFrames = Math.max(1, Math.round(totalDuration * options.fps));
    const frameJobs: Array<{ frame: number; scene: Scene; index: number; progress: number; fade: number }> = [];
    for (const [index, timing] of timings.entries()) {
      const frames = Math.max(1, Math.round(timing.duration * options.fps));
      const fadeSec = Math.min(options.transitionSec, timing.duration * 0.4);
      for (let i = 0; i < frames; i++) {
        const progress = frames === 1 ? 1 : i / (frames - 1);
        const fade = fadeSec > 0 ? Math.min(1, i / options.fps / fadeSec) : 1;
        frameJobs.push({ frame: frameJobs.length + 1, scene: timing.scene, index, progress, fade });
      }
    }
    while (frameJobs.length < totalFrames) {
      const last = frameJobs[frameJobs.length - 1];
      frameJobs.push({ ...last, frame: frameJobs.length + 1, progress: 1, fade: 1 });
    }

    const concurrency = Math.max(2, Math.min(8, cpus().length));
    let rendered = 0;
    await mapLimit(frameJobs, concurrency, async (job) => {
      if (ctx?.signal?.aborted) throw new ExecutorError("ABORTED", "渲染被中断");
      let svg = sceneSvg(job.scene, job.index, job.progress);
      const kind = job.scene.transition ?? "fade";
      if (job.fade < 1 && kind !== "cut") {
        const prev = job.index === 0 ? blank : tailFrame(job.index - 1);
        svg = composeTransition(prev, svg, kind, job.fade, options.width, options.height, palette.paper);
      }
      await sharp(Buffer.from(svg)).png({ compressionLevel: 3 }).toFile(join(framesDir, `f${String(job.frame).padStart(5, "0")}.png`));
      rendered++;
      if (verbose && rendered % 60 === 0) log(`帧 ${rendered}/${frameJobs.length}`);
    });

    // —— 3. 音轨：按页补静音再拼，保证与画面对齐
    let audioPath: string | undefined;
    if (timings.some((t) => t.audio)) {
      const segments: string[] = [];
      if (options.leadSec > 0) {
        const lead = join(audioDir, "lead.wav");
        await makeSilence(options.leadSec, lead);
        segments.push(lead);
      }
      for (const [index, timing] of timings.entries()) {
        const head = index === 0 ? options.leadSec : 0;
        const tail = index === timings.length - 1 ? options.tailSec : 0;
        const target = Math.max(0.1, timing.duration - head - tail);
        if (timing.audio) {
          const padded = join(audioDir, `${timing.scene.id || `p${index + 1}`}.wav`);
          await padAudio(timing.audio, target, padded);
          segments.push(padded);
        } else {
          const silent = join(audioDir, `silent-${index}.wav`);
          await makeSilence(target, silent);
          segments.push(silent);
        }
      }
      if (options.tailSec > 0) {
        const tail = join(audioDir, "tail.wav");
        await makeSilence(options.tailSec, tail);
        segments.push(tail);
      }
      audioPath = join(workRoot, "narration.wav");
      await concatAudio(segments, audioPath);
    }

    // —— 4. 编码
    const outPath = join(workRoot, `${slug(storyboard.title)}.mp4`);
    await encodeVideo({
      framesDir,
      fps: options.fps,
      outPath,
      audioPath,
      crf: options.crf,
      preset: options.preset,
    });

    // —— 5. 字幕、计划、海报
    const srt = buildSrt(timings);
    const srtPath = join(workRoot, "字幕.srt");
    await writeFile(srtPath, srt, "utf8");

    const plan = {
      title: storyboard.title,
      source: storyboard.source,
      mode: options.mode,
      size: { width: options.width, height: options.height },
      fps: options.fps,
      durationSec: Number(totalDuration.toFixed(2)),
      tts: { requested: options.tts, used: ttsBackend, voice: storyboard.voice || options.voice, error: ttsError },
      lint: { issues: lint, summary: formatIssues(lint), stats },
      scenes: timings.map((t) => ({
        id: t.scene.id,
        kind: t.scene.kind,
        camera: t.scene.camera,
        transition: t.scene.transition,
        start: Number(t.start.toFixed(2)),
        duration: Number(t.duration.toFixed(2)),
        narration: t.scene.narration,
        hasAudio: Boolean(t.audio),
      })),
    };
    await writeFile(join(workRoot, "plan.json"), JSON.stringify(plan, null, 2), "utf8");

    // 海报：取第二页画完的那一帧，没有第二页就取第一页
    const posterIndex = Math.min(1, timings.length - 1);
    const posterSvg = sceneSvg(timings[posterIndex].scene, posterIndex, 1);
    const posterPath = join(workRoot, "poster.jpg");
    await sharp(Buffer.from(posterSvg)).jpeg({ quality: 88 }).toFile(posterPath);

    const frames = (await readdir(framesDir)).length;
    const assets: GeneratedAsset[] = [{ media: "video", mime: "video/mp4", url: outPath }];

    return {
      executor: this.id,
      assets,
      latencyMs: Date.now() - started,
      raw: {
        out: outPath,
        poster: posterPath,
        subtitles: srtPath,
        plan: join(workRoot, "plan.json"),
        frames,
        fps: options.fps,
        mode: options.mode,
        durationSec: Number(totalDuration.toFixed(2)),
        tts: { used: ttsBackend, voice: storyboard.voice || options.voice, error: ttsError },
        scenes: timings.length,
        palette,
        lint,
        stats,
      },
    };
  }
}

function slug(title: string): string {
  const cleaned = title.replace(/[\\/:*?"<>|\s]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned.slice(0, 40) || "whiteboard";
}

function buildSrt(timings: SceneTiming[]): string {
  const cues: Array<{ start: number; end: number; text: string }> = [];
  for (const timing of timings) {
    if (!sceneHasBody(timing.scene) || !timing.scene.narration.trim()) continue;
    cues.push(...captionCues(timing.scene.narration, timing.start, timing.duration));
  }
  return cues
    .map((cue, i) => `${i + 1}\n${srtTime(cue.start)} --> ${srtTime(cue.end)}\n${cue.text}\n`)
    .join("\n");
}

export { renderFrame, sceneHasBody } from "./frame.ts";
export {
  loadStoryboard,
  parseMarkdown,
  parseJson,
  storyboardFromNarration,
  estimateDuration,
  applyMode,
  normalizeMode,
  resolveMotion,
  normalizeCamera,
  normalizeTransition,
  defaultCamera,
} from "./storyboard.ts";
export { lintStoryboard, storyboardStats, formatIssues } from "./lint.ts";
export { composeTransition } from "./transition.ts";
export { normalizePalette, DEFAULT_PALETTE } from "./palette.ts";
export { detectEdgeTts } from "./tts.ts";
export { programFrame } from "./program.ts";
export type { Storyboard, Scene, SceneKind, VideoMode, CameraKind, TransitionKind } from "./storyboard.ts";
export type { LintIssue, LintLevel } from "./lint.ts";

export default LocalVideoExecutor;
