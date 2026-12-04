/**
 * 准备 Remotion 视频资源：
 *   1. 把 packages/web/public/relight 链接到本包的 public/relight（不复制素材）
 *   2. 合成音轨 public/audio/{click,bgm}.wav
 *
 * Windows 用 junction（无需管理员权限），其他平台用 symlink。
 * 幂等：链接和音频已存在则跳过。
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, symlinkSync, lstatSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, "..");
const link = path.join(pkgRoot, "public", "relight");
const target = path.resolve(pkgRoot, "..", "web", "public", "relight");

if (!existsSync(target)) {
  console.error(`[relight-video] 源资源不存在：${target}`);
  console.error("[relight-video] 请先运行 pnpm build:relight-stills && pnpm build:relight-skills");
  process.exit(1);
}

if (lstatSync(link, { throwIfNoEntry: false }) || existsSync(link)) {
  console.log(`[relight-video] 资源链接已存在：${link}`);
} else {
  mkdirSync(path.dirname(link), { recursive: true });
  symlinkSync(target, link, process.platform === "win32" ? "junction" : "dir");
  console.log(`[relight-video] 已链接 ${link} -> ${target}`);
}

// 合成音轨：音频文件缺失时才生成
const click = path.join(pkgRoot, "public", "audio", "click.wav");
const bgm = path.join(pkgRoot, "public", "audio", "bgm.wav");
if (existsSync(click) && existsSync(bgm)) {
  console.log("[relight-video] 音轨已存在，跳过合成");
} else {
  console.log("[relight-video] 正在合成音轨…");
  execFileSync(process.execPath, [path.join(here, "build-audio.mjs")], { stdio: "inherit" });
}
