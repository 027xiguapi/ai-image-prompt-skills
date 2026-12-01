// 把单张图压成 webp：node scripts/resize-webp.mjs <in> <out> [长边=560] [质量=70]
import sharp from "sharp";

const [inPath, outPath, maxEdge = "560", quality = "70"] = process.argv.slice(2);
if (!inPath || !outPath) {
  console.error("用法：node scripts/resize-webp.mjs <in> <out> [长边] [质量]");
  process.exit(2);
}
const info = await sharp(inPath)
  .rotate()
  .resize({ width: Number(maxEdge), height: Number(maxEdge), fit: "inside", withoutEnlargement: true })
  .webp({ quality: Number(quality) })
  .toFile(outPath);
console.log(JSON.stringify({ width: info.width, height: info.height, size: info.size }));
