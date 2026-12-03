/**
 * 把 PSD 预烘焙成「manifest + 逐层 PNG」，供 /canvas 秒开示例。
 *
 * 为什么不在前端实时解析：food.psd 有 107MB / 176 层，每次打开页面都要
 * 下载 → 解析 → 逐层上传图库（176 次请求），既慢又污染素材库。
 * 烘焙后前端只拉一个几十 KB 的 manifest + 逐层静态图片，保存设计稿时
 * 引用的也是稳定路径。
 *
 * 用法（在 packages/web 下）：
 *   node scripts/bake-psd.mjs                           # 默认 public/psd/food.psd
 *   node scripts/bake-psd.mjs public/psd/x.psd out/dir  # 指定输入输出
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Psd from "@webtoon/psd";
import sharp from "sharp";

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC = path.join(PKG_ROOT, "public");

const SRC = path.resolve(PKG_ROOT, process.argv[2] ?? "public/psd/food.psd");
const OUT = path.resolve(PKG_ROOT, process.argv[3] ?? "public/psd/food");

if (!OUT.startsWith(PUBLIC)) {
  console.error(`输出目录必须在 ${PUBLIC} 下，否则前端拿不到静态路径`);
  process.exit(1);
}
const URL_BASE = "/" + path.relative(PUBLIC, OUT).split(path.sep).join("/");

const t0 = Date.now();
const buf = await fs.readFile(SRC);
const psd = Psd.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
await fs.mkdir(OUT, { recursive: true });

const layers = [];
let index = 0;
let blank = 0;
let failed = 0;

for (const layer of psd.layers) {
  if (layer.isHidden || layer.width <= 0 || layer.height <= 0) continue;

  let rgba;
  try {
    rgba = await layer.composite();
  } catch {
    failed += 1;
    continue;
  }
  if (!rgba || rgba.length < layer.width * layer.height * 4) {
    failed += 1;
    continue;
  }

  // 全透明图层没必要占一个文件
  let empty = true;
  for (let q = 3; q < rgba.length; q += 4) {
    if (rgba[q] !== 0) {
      empty = false;
      break;
    }
  }
  if (empty) {
    blank += 1;
    continue;
  }

  const file = `L${String(index).padStart(3, "0")}.png`;
  await sharp(Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), {
    raw: { width: layer.width, height: layer.height, channels: 4 },
  })
    .png({ compressionLevel: 9 })
    .toFile(path.join(OUT, file));

  layers.push({
    name: layer.name || `图层 ${index + 1}`,
    left: layer.left,
    top: layer.top,
    width: layer.width,
    height: layer.height,
    opacity: typeof layer.composedOpacity === "number" ? layer.composedOpacity : 1,
    src: `${URL_BASE}/${file}`,
  });
  index += 1;
  if (index % 20 === 0) process.stdout.write(`  ${index} 层…\n`);
}

await fs.writeFile(
  path.join(OUT, "manifest.json"),
  JSON.stringify({ version: 1, source: path.basename(SRC), width: psd.width, height: psd.height, layers }),
);

const files = (await fs.readdir(OUT)).filter((f) => f.endsWith(".png"));
let bytes = 0;
for (const f of files) bytes += (await fs.stat(path.join(OUT, f))).size;

console.log(`完成：${layers.length} 层 · 空层 ${blank} · 失败 ${failed}`);
console.log(`输出 ${path.relative(PKG_ROOT, OUT)} · ${(bytes / 1048576).toFixed(1)}MB · ${((Date.now() - t0) / 1000).toFixed(1)}s`);
