/**
 * 17 种打光的对照图 → 网页资源。
 *
 * 这 17 张是「同一张底图 + 17 种打光」的生成结果（ImageGen 图生图，4:3），
 * 用来在 /relight 的轮播里做单变量对比：人物、姿态、构图完全一致，只有光变了。
 * 另有一张 original.webp 是用户给的那张原始均匀亮光底图，作为轮播的第 0 帧，
 * 让观众先看原片，再随时间推进看同一张脸被重新打光。
 *
 * 原始 PNG 体积较大（每张 ~900KB），这里统一压成 1200 宽 webp q80，
 * 输出到 packages/web/public/relight/skills/<preset-id>.webp，
 * 文件名直接对应 lib/lighting.ts 里的光型 id，组件按 id 拼路径即可，不需要清单。
 *
 * 用法：
 *   node scripts/build-relight-skills.mjs [源目录]
 *   源目录默认 .tmp-out/skills-raw，每个子目录一个光型 id，取其中最新的一张图。
 */

import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const SRC = process.argv[2] ?? ".tmp-out/skills-raw";
const OUT = "packages/web/public/relight/skills";
const WIDTH = 1200;
const QUALITY = 80;

/**
 * 与 lib/lighting.ts 的 17 个 id 一一对应，同时决定轮播顺序。
 * original 是用户上传的原始底图（轮播第 0 帧），放在最前面。
 */
const ORDER = [
  "original",
  "rembrandt",
  "butterfly",
  "loop",
  "split",
  "clamshell",
  "broad",
  "short",
  "top",
  "rim",
  "window",
  "sunset",
  "lowkey",
  "neon",
  "candle",
  "volumetric",
  "hard",
  "soft",
];

function newestImage(dir) {
  const files = fs
    .readdirSync(dir)
    .filter((f) => /\.(png|jpe?g|webp)$/i.test(f))
    .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  return files[0]?.f ?? null;
}

async function main() {
  if (!fs.existsSync(SRC)) {
    console.error(`源目录不存在：${SRC}`);
    process.exit(1);
  }
  fs.mkdirSync(OUT, { recursive: true });

  let total = 0;
  let missing = [];

  for (const id of ORDER) {
    const dir = path.join(SRC, id);
    if (!fs.existsSync(dir)) {
      missing.push(id);
      continue;
    }
    const file = newestImage(dir);
    if (!file) {
      missing.push(id);
      continue;
    }

    const src = path.join(dir, file);
    const meta = await sharp(src).metadata();
    const dest = path.join(OUT, `${id}.webp`);

    await sharp(src)
      .resize({ width: WIDTH, withoutEnlargement: true })
      .webp({ quality: QUALITY })
      .toFile(dest);

    const bytes = fs.statSync(dest).size;
    total += bytes;
    const w = Math.min(WIDTH, meta.width);
    console.log(
      `  ${id.padEnd(12)} ← ${file.slice(0, 34).padEnd(34)} ${meta.width}x${meta.height} → ${w}x${Math.round((w * meta.height) / meta.width)}  ${(bytes / 1024).toFixed(0)}KB`
    );
  }

  console.log(`\n完成：${ORDER.length - missing.length}/${ORDER.length} 张，共 ${(total / 1024 / 1024).toFixed(2)} MB`);
  console.log(`  输出 → ${OUT}`);
  if (missing.length) console.log(`  缺失：${missing.join(", ")}`);
}

main();
