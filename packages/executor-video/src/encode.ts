/**
 * 编码：帧序列 + 音轨 → mp4。
 *
 * 只用 ffmpeg 可执行文件，不打包二进制：先看 MEDIAFORGE_FFMPEG，
 * 再看 PATH 里的 ffmpeg，最后找 node_modules/ffmpeg-static。
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

function run(command: string, args: string[], timeoutMs = 600000): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolvePromise) => {
    const child = spawn(command, args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout?.on("data", (d) => (stdout += String(d)));
    child.stderr?.on("data", (d) => (stderr += String(d)));
    child.on("error", (err) => {
      clearTimeout(timer);
      resolvePromise({ code: -1, stdout, stderr: String(err) });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolvePromise({ code: code ?? -1, stdout, stderr });
    });
  });
}

let cachedFfmpeg: string | undefined;

export function resolveFfmpeg(): string {
  if (cachedFfmpeg) return cachedFfmpeg;
  const envPath = process.env.MEDIAFORGE_FFMPEG;
  if (envPath && existsSync(envPath)) {
    cachedFfmpeg = envPath;
    return envPath;
  }
  const candidates = [
    join(process.cwd(), "node_modules", "ffmpeg-static", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg"),
    resolve(process.cwd(), "node_modules/.bin", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      cachedFfmpeg = candidate;
      return candidate;
    }
  }
  cachedFfmpeg = "ffmpeg";
  return "ffmpeg";
}

export async function hasFfmpeg(): Promise<boolean> {
  const result = await run(resolveFfmpeg(), ["-version"], 15000);
  return result.code === 0;
}

export async function probeDuration(file: string): Promise<number | undefined> {
  const ffmpeg = resolveFfmpeg();
  const ffprobe = ffmpeg.replace(/ffmpeg(\.exe)?$/i, (m) => (m.endsWith(".exe") ? "ffprobe.exe" : "ffprobe"));
  const result = await run(ffprobe, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], 20000);
  if (result.code !== 0) return undefined;
  const value = Number(result.stdout.trim().split(/\r?\n/).pop());
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

/** 把一段音频补静音到指定长度（wav，44.1k 立体声，方便直接拼接） */
export async function padAudio(input: string, seconds: number, outPath: string): Promise<void> {
  const result = await run(resolveFfmpeg(), [
    "-y",
    "-i",
    input,
    "-af",
    "apad",
    "-t",
    seconds.toFixed(3),
    "-ar",
    "44100",
    "-ac",
    "2",
    outPath,
  ]);
  if (result.code !== 0) throw new Error(`补齐音频失败: ${result.stderr.slice(-400)}`);
}

export async function makeSilence(seconds: number, outPath: string): Promise<void> {
  const result = await run(resolveFfmpeg(), [
    "-y",
    "-f",
    "lavfi",
    "-i",
    "anullsrc=r=44100:cl=stereo",
    "-t",
    seconds.toFixed(3),
    outPath,
  ]);
  if (result.code !== 0) throw new Error(`生成静音失败: ${result.stderr.slice(-400)}`);
}

export async function concatAudio(files: string[], outPath: string): Promise<void> {
  if (files.length === 0) throw new Error("没有可拼接的音轨");
  if (files.length === 1) {
    const result = await run(resolveFfmpeg(), ["-y", "-i", files[0], outPath]);
    if (result.code !== 0) throw new Error(`复制音轨失败: ${result.stderr.slice(-400)}`);
    return;
  }
  const listFile = join(dirname(outPath), "audio-list.txt");
  await writeFile(listFile, files.map((f) => `file '${f.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`).join("\n"), "utf8");
  const result = await run(resolveFfmpeg(), ["-y", "-f", "concat", "-safe", "0", "-i", listFile, "-c", "copy", outPath]);
  if (result.code !== 0) throw new Error(`拼接音轨失败: ${result.stderr.slice(-400)}`);
}

export interface EncodeOptions {
  framesDir: string;
  fps: number;
  outPath: string;
  audioPath?: string;
  crf?: number;
  preset?: string;
}

export async function encodeVideo(options: EncodeOptions): Promise<void> {
  await mkdir(dirname(options.outPath), { recursive: true });
  const pattern = join(options.framesDir, "f%05d.png");
  const args = ["-y", "-framerate", String(options.fps), "-i", pattern];
  if (options.audioPath) args.push("-i", options.audioPath);
  args.push(
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-crf",
    String(options.crf ?? 20),
    "-preset",
    options.preset ?? "veryfast",
    "-movflags",
    "+faststart",
  );
  if (options.audioPath) args.push("-c:a", "aac", "-b:a", "128k", "-shortest");
  args.push(options.outPath);
  const result = await run(resolveFfmpeg(), args);
  if (result.code !== 0) throw new Error(`ffmpeg 编码失败: ${result.stderr.slice(-600)}`);
}
