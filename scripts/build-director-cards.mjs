// 把「导演视觉风格色卡」整理成 web 可用的缩略图 + 索引。
// 用法：node scripts/build-director-cards.mjs [源目录]
// 默认源：C:/Users/Administrator/Desktop/光影/导演视觉风格色卡整合版_SKILL_整合版_200位
// 产物：packages/web/public/directors/<编号>.webp + index.json
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const SOURCE =
  process.argv[2] ||
  process.env.DIRECTOR_CARDS_DIR ||
  "C:/Users/Administrator/Desktop/光影/导演视觉风格色卡整合版_SKILL_整合版_200位";

const OUT_DIR = join(root, "packages", "web", "public", "directors");
const WIDTH = 960;
const QUALITY = 80;

if (!existsSync(SOURCE)) {
  console.error(`源目录不存在：${SOURCE}`);
  process.exit(1);
}
mkdirSync(OUT_DIR, { recursive: true });

/** 优先横版主色卡，其次方版影调色卡，最后兜底任意 png */
function pickImage(dir) {
  const cp = join(dir, "assets", "color_palettes");
  if (!existsSync(cp)) return null;
  const files = readdirSync(cp).filter((f) => /\.(png|jpe?g|webp)$/i.test(f));
  const order = ["palette_main.png", "影调色卡.png", "palette_vertical.png"];
  for (const name of order) {
    if (files.includes(name)) return join(cp, name);
  }
  return files.length ? join(cp, files[0]) : null;
}

const categories = [];
const items = [];
let skipped = 0;
let failed = 0;

const catDirs = readdirSync(SOURCE)
  .filter((f) => /^\d{2}_/.test(f) && statSync(join(SOURCE, f)).isDirectory())
  .sort();

for (const catDir of catDirs) {
  const [, catId, catTitle] = catDir.match(/^(\d{2})_(.+)$/) || [];
  if (!catId) continue;
  const catPath = join(SOURCE, catDir);
  let catCount = 0;

  const dirs = readdirSync(catPath)
    .filter((f) => /^\d{3}_/.test(f) && statSync(join(catPath, f)).isDirectory())
    .sort();

  for (const dirName of dirs) {
    const m = dirName.match(/^(\d{3})_([^_]+)_(.+)$/);
    if (!m) {
      skipped++;
      continue;
    }
    const [, no, nameEn, nameZh] = m;
    const dir = join(catPath, dirName);
    const src = pickImage(dir);
    if (!src) {
      skipped++;
      continue;
    }

    let meta = {};
    const pjPath = join(dir, "assets", "color_palettes", "palette.json");
    if (existsSync(pjPath)) {
      try {
        meta = JSON.parse(readFileSync(pjPath, "utf8"));
      } catch {
        meta = {};
      }
    }

    const dest = join(OUT_DIR, `${no}.webp`);
    let outMeta = { width: 0, height: 0 };
    try {
      outMeta = await sharp(src)
        .resize({ width: WIDTH, withoutEnlargement: true })
        .webp({ quality: QUALITY })
        .toFile(dest);
    } catch (e) {
      console.error(`转换失败 ${dirName}: ${e.message}`);
      failed++;
      continue;
    }

    const primary = (meta.palette?.primary || []).slice(0, 6).map((c) => ({
      hex: c.hex,
      name: c.name_zh || c.name_en || "",
      ratio: c.ratio ?? null,
    }));

    items.push({
      no,
      nameZh: meta.director?.name_zh || nameZh,
      nameEn: meta.director?.name_en || nameEn,
      categoryId: catId,
      category: meta.director?.category ? meta.director.category.replace(/^\d{2}_/, "") : catTitle,
      nationality: meta.director?.nationality || "",
      years: meta.director?.active_years || meta.director?.era || "",
      image: `/directors/${no}.webp`,
      width: outMeta.width,
      height: outMeta.height,
      bytes: statSync(dest).size,
      colors: primary,
    });
    catCount++;
  }

  if (catCount > 0) {
    categories.push({ id: catId, title: catTitle, count: catCount });
  }
}

const manifest = {
  generatedAt: new Date().toISOString(),
  source: SOURCE,
  total: items.length,
  skipped,
  failed,
  categories,
  items,
};
writeFileSync(join(OUT_DIR, "index.json"), JSON.stringify(manifest, null, 2));

const totalBytes = items.reduce((s, i) => s + i.bytes, 0);
console.log(
  `完成：${items.length} 张（跳过 ${skipped} 个无素材目录，失败 ${failed}），` +
    `共 ${(totalBytes / 1048576).toFixed(1)} MB，平均 ${Math.round(totalBytes / Math.max(1, items.length) / 1024)} KB`,
);
console.log(`索引：${join(OUT_DIR, "index.json")}`);
