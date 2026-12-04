/**
 * 把 Remotion 的输出转成剪辑软件兼容的 MP4。
 *
 * Remotion 默认按 JPEG 帧全范围（pc / yuvj420p）编码，
 * 剪映等软件不认这个格式，导入会失败或黑屏。
 * 这里转成标准的有限范围（tv / yuv420p）+ BT.709，画质无损感知。
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, unlinkSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, "..");
const src = path.join(pkgRoot, "out", "relight-film.mp4");
const tmp = path.join(pkgRoot, "out", "relight-film-compat.mp4");

// 先探测像素格式，已经是 yuv420p 就跳过
const probe = execFileSync(
  "ffprobe",
  ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=pix_fmt", "-of", "csv=p=0", src],
  { encoding: "utf8" },
).replace(/[,\s]/g, "");

if (probe === "yuv420p") {
  console.log("[compat] 已是 yuv420p，跳过转换");
  process.exit(0);
}

console.log(`[compat] ${probe} -> yuv420p（剪映兼容）`);
execFileSync(
  "ffmpeg",
  [
    "-y",
    "-v", "error",
    "-i", src,
    "-vf", "scale=in_range=pc:out_range=tv,format=yuv420p",
    "-c:v", "libx264", "-preset", "medium", "-crf", "18",
    "-profile:v", "high", "-level", "4.0",
    "-color_range", "tv", "-colorspace", "bt709",
    "-color_primaries", "bt709", "-color_trc", "bt709",
    "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
    "-movflags", "+faststart",
    tmp,
  ],
  { stdio: "inherit" },
);
// 用 copyFileSync 而非 renameSync：目标文件可能被预览面板占用，rename 会 EPERM
copyFileSync(tmp, src);
unlinkSync(tmp);
console.log("[compat] 转换完成");
