// 把 out/case-images.json 的源图压缩进 references/cases/<source>/，并生成 references/cases/index.json
// 用法：node scripts/import-case-images.mjs [--max 200]   长边 480 / quality 70
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, renameSync, copyFileSync, statSync, rmSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const listPath = join(root, "out", "case-images.json");
if (!existsSync(listPath)) { console.error("先跑 node scripts/scan-case-images.mjs"); process.exit(1); }
const { sources, items } = JSON.parse(readFileSync(listPath, "utf8"));
const outRoot = join(root, "references", "cases");
mkdirSync(outRoot, { recursive: true });

const MAX_EDGE = 480;
const QUALITY = 70;
const limitArg = process.argv.indexOf("--max");
const limit = limitArg > 0 ? Number(process.argv[limitArg + 1]) : Infinity;

const result = [];
const bySource = {};
let fail = 0;
const t0 = Date.now();

for (const it of items) {
  if (result.length >= limit) break;
  const src = join(root, it.file);
  const dir = join(outRoot, it.source);
  mkdirSync(dir, { recursive: true });
  const dest = join(dir, `${it.id}.webp`);
  let meta = null;
  if (!existsSync(src) && !(existsSync(dest) && statSync(dest).size > 3000)) { fail++; continue; }
  if (existsSync(dest) && statSync(dest).size > 3000) {
    meta = { width: 0, height: 0, size: statSync(dest).size };
  } else if (src.endsWith(".webp") && statSync(src).size > 3000) {
    // 已经是压缩好的 webp，直接搬过去
    if (src !== dest) { try { renameSync(src, dest); } catch { copyFileSync(src, dest); } }
    meta = { width: 0, height: 0, size: statSync(dest).size };
  } else {
    try {
      meta = await sharp(src).rotate()
        .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true })
        .webp({ quality: QUALITY })
        .toFile(dest);
    } catch (e) {
      fail++;
      continue;
    }
  }
  result.push({
    id: it.id,
    source: it.source,
    file: join("cases", it.source, `${it.id}.webp`).split("\\").join("/"),
    title: it.title,
    author: it.author,
    prompt: it.prompt,
    category: it.category,
    sourceUrl: it.sourceUrl,
    w: meta.width,
    h: meta.height,
    kb: Math.round(meta.size / 1024),
  });
  bySource[it.source] = (bySource[it.source] ?? 0) + 1;
  if (result.length % 200 === 0) console.log(`  … ${result.length} 张，已 ${Math.round((Date.now() - t0) / 1000)}s`);
}

const byCat = {};
for (const r of result) byCat[r.category] = (byCat[r.category] ?? 0) + 1;
const totalKB = result.reduce((n, r) => n + r.kb, 0);

writeFileSync(
  join(outRoot, "index.json"),
  `${JSON.stringify({
    note: "案例缩略图库：长边 480 webp，仅供选型参考；完整提示词与原始作品请回各来源仓库。",
    count: result.length,
    bySource,
    byCategory: byCat,
    sources,
    items: result,
  }, null, 0)}\n`,
  "utf8",
);

console.log(`导入完成：${result.length} 张 / ${Math.round(totalKB / 1024)} MB / 失败 ${fail} / ${Math.round((Date.now() - t0) / 1000)}s`);
for (const [k, v] of Object.entries(bySource)) console.log(`  ${k}: ${v}`);
console.log("分类：", Object.entries(byCat).map(([k, v]) => `${k} ${v}`).join(" / "));
