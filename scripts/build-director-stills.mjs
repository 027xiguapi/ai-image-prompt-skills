/**
 * 把 200 位导演的电影截图压成网页画廊资源。
 *
 * 每位导演取：
 *   1. 00_frames_contact_sheet.jpg —— 4×4 总览图（129 位有，带片名标注）
 *   2. 最多 3 张代表帧 —— 优先 film-01/02/03-frame-02，跨三部片取，保证差异
 *
 * 产物：
 *   packages/web/public/directors/stills/<编号>/<n>.webp
 *   packages/web/public/directors/stills/index.json  —— 编号 → 剧照列表
 *
 * 弹框点开才拉这份索引，色卡墙首屏不受影响。
 * 用法：node scripts/build-director-stills.mjs [源目录]
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const SOURCE =
  process.argv[2] ||
  process.env.DIRECTOR_CARDS_DIR ||
  "C:/Users/Administrator/Desktop/光影/导演视觉风格色卡整合版_SKILL_整合版_200位";

const OUT_DIR = join(root, "packages", "web", "public", "directors", "stills");
const FRAMES = 3;
const SHEET_W = 1200; // 总览图 4×4，太小就读不出片名
const FRAME_W = 720;

if (!existsSync(SOURCE)) {
  console.error(`源目录不存在：${SOURCE}`);
  process.exit(1);
}
mkdirSync(OUT_DIR, { recursive: true });

/** film-03-frame-02.jpg → { film: 3, frame: 2 } */
function parseFrame(f) {
  const m = /^film-(\d{2})-frame-(\d{2})\.(jpg|jpeg|png|webp)$/i.exec(f);
  return m ? { film: Number(m[1]), frame: Number(m[2]) } : null;
}

/** 片名：源目录里 manifest 有两种命名，再退到 palette.json */
function titlesOf(dir) {
  const refs = join(dir, "assets", "references");
  for (const name of ["reference_director_manifest.json", "director-manifest.json"]) {
    const p = join(refs, name);
    if (!existsSync(p)) continue;
    try {
      const j = JSON.parse(readFileSync(p, "utf8"));
      const list = (j.films || []).map((f) => f.title_zh || f.title_en || "").filter(Boolean);
      if (list.length) return list;
    } catch {
      /* 换下一个来源 */
    }
  }
  const pp = join(dir, "assets", "color_palettes", "palette.json");
  if (existsSync(pp)) {
    try {
      const j = JSON.parse(readFileSync(pp, "utf8"));
      return (j.real_palettes || [])
        .map((f) => f.title_zh || f.title_en || "")
        .filter(Boolean);
    } catch {
      /* 没有片名就留空 */
    }
  }
  return [];
}

/** 源目录里混着下载失败的 HTML（扩展名却是 .jpg），按文件头过滤 */
function isImageFile(p) {
  try {
    const b = readFileSync(p);
    if (b[0] === 0xff && b[1] === 0xd8) return true; // jpeg
    if (b[0] === 0x89 && b.toString("ascii", 1, 4) === "PNG") return true;
    if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return true;
  } catch {
    /* 读不到就跳过 */
  }
  return false;
}

function selectFrames(files) {
  const parsed = files
    .map((f) => ({ f, p: parseFrame(f) }))
    .filter((x) => x.p);
  // 跨片取，每部先挑 frame-02，不够再补其它帧
  const byFilm = new Map();
  for (const x of parsed) {
    if (!byFilm.has(x.p.film)) byFilm.set(x.p.film, []);
    byFilm.get(x.p.film).push(x);
  }
  const picked = [];
  for (const [, list] of [...byFilm.entries()].sort((a, b) => a[0] - b[0])) {
    list.sort((a, b) => Math.abs(a.p.frame - 2) - Math.abs(b.p.frame - 2));
    picked.push(list[0]);
    if (picked.length >= FRAMES) break;
  }
  if (picked.length < FRAMES) {
    const extra = files.filter(
      (f) => !/^00_frames_contact_sheet\./i.test(f) && !picked.some((x) => x.f === f)
    );
    for (const f of extra) {
      picked.push({ f, p: parseFrame(f) });
      if (picked.length >= FRAMES) break;
    }
  }
  return picked;
}

const manifest = {};
let total = 0;
let bytesSum = 0;
let withSheet = 0;
let failed = 0;

const cats = readdirSync(SOURCE)
  .filter((f) => /^\d{2}_/.test(f))
  .sort();

for (const cat of cats) {
  const catPath = join(SOURCE, cat);
  for (const dirName of readdirSync(catPath).filter((d) => /^\d{3}_/.test(d)).sort()) {
    const no = dirName.slice(0, 3);
    const dir = join(catPath, dirName);
    const stillDir = join(dir, "assets", "film_stills");
    if (!existsSync(stillDir)) continue;

    const files = readdirSync(stillDir)
      .filter((f) => /\.(png|jpe?g|webp)$/i.test(f))
      .filter((f) => isImageFile(join(stillDir, f)));
    if (!files.length) continue;

    const targetDir = join(OUT_DIR, no);
    mkdirSync(targetDir, { recursive: true });
    const titles = titlesOf(dir);
    const list = [];
    let n = 0;

    const add = async (file, label, kind, width) => {
      const src = join(stillDir, file);
      const dest = join(targetDir, `${n}.webp`);
      try {
        const out = await sharp(src)
          .resize({ width, withoutEnlargement: true })
          .webp({ quality: 72 })
          .toFile(dest);
        const bytes = statSync(dest).size;
        bytesSum += bytes;
        list.push({
          src: `/directors/stills/${no}/${n}.webp`,
          label,
          kind,
          w: out.width,
          h: out.height,
          bytes,
        });
        n++;
        total++;
        return true;
      } catch (e) {
        console.error(`  转换失败 ${no}/${file}: ${e.message}`);
        failed++;
        return false;
      }
    };

    const sheet = files.find((f) => /^00_frames_contact_sheet\./i.test(f));
    if (sheet) {
      if (await add(sheet, "16 帧总览 · 带片名", "sheet", SHEET_W)) withSheet++;
    }

    for (const x of selectFrames(files)) {
      const p = x.p;
      const title = p ? titles[p.film - 1] : "";
      const label = p
        ? `${title ? `《${title}》` : `影片 ${String(p.film).padStart(2, "0")}`} · 帧 ${String(p.frame).padStart(2, "0")}`
        : x.f.replace(/\.[^.]+$/, "").replace(/_/g, " ");
      await add(x.f, label, "frame", FRAME_W);
    }

    if (list.length) manifest[no] = list;
  }
}

writeFileSync(join(OUT_DIR, "index.json"), JSON.stringify(manifest));
console.log(
  `完成：${Object.keys(manifest).length} 位导演，${total} 张剧照` +
    `（${withSheet} 张总览图），${(bytesSum / 1048576).toFixed(1)} MB，失败 ${failed}`
);
console.log(`索引：${join(OUT_DIR, "index.json")}`);
