// 按 code → uri 映射下载预览图并压成 webp 缩略图。
// 用法：node scripts/fetch-preview-webp.mjs <mapping.json> [长边=560] [质量=70]
// mapping.json: { "CM-001": "https://...", ... }
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(repoRoot, "references", "templates", "preview");
const [mappingPath, maxEdge = "560", quality = "70"] = process.argv.slice(2);
if (!mappingPath) {
  console.error("用法：node scripts/fetch-preview-webp.mjs <mapping.json> [长边] [质量]");
  process.exit(2);
}

const mapping = JSON.parse(readFileSync(mappingPath, "utf8"));
mkdirSync(outDir, { recursive: true });
const report = [];

for (const [code, uri] of Object.entries(mapping)) {
  const webpPath = join(outDir, `${code}.webp`);
  const tmpPath = join(outDir, `_${code}.raw`);
  if (existsSync(webpPath)) {
    report.push({ code, ok: true, skipped: true });
    continue;
  }
  try {
    const res = await fetch(uri, { redirect: "follow" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    writeFileSync(tmpPath, buf);
    const info = await sharp(tmpPath)
      .rotate()
      .resize({ width: Number(maxEdge), height: Number(maxEdge), fit: "inside", withoutEnlargement: true })
      .webp({ quality: Number(quality) })
      .toFile(webpPath);
    report.push({ code, ok: true, width: info.width, height: info.height, size: info.size });
  } catch (err) {
    report.push({ code, ok: false, error: String(err.message ?? err) });
  } finally {
    rmSync(tmpPath, { force: true });
  }
}

console.log(JSON.stringify(report, null, 2));
const failed = report.filter((r) => !r.ok);
process.exit(failed.length ? 1 : 0);
