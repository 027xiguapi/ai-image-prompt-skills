/**
 * 把本地「导演视觉风格色卡」里的电影剧照，接到 /relight 灯箱的光片上。
 *
 * 每个光型手挑一帧最能说明这种光的画面（导演 + 具体文件），
 * 压成 640 宽 webp 放进 public/relight/stills/，同时生成
 * packages/web/lib/relight-stills.ts 供组件直接静态引用（不走运行时 fetch）。
 *
 * 素材补齐后重跑本脚本即可，页面无需改动。
 * 用法: pnpm build:relight-stills
 */

import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const SRC =
  "C:/Users/Administrator/Desktop/光影/导演视觉风格色卡整合版_SKILL_整合版_200位";
const OUT_DIR = "packages/web/public/relight/stills";
const TS_OUT = "packages/web/lib/relight-stills.ts";

/**
 * preset   : 对应 lib/lighting.ts 里的光型 id
 * dir      : 源目录里的导演文件夹（片段匹配即可）
 * file     : film_stills 下的文件名
 * title    : 片名覆盖（一般不用给，会自动从 manifest / real_palettes 推）
 *
 * 挑帧原则：这帧要能说明这种光，同时导演落在对应的风格分类里 ——
 * 页面上「按导演风格分类」的标签就是从这里来的。
 */
const PICKS = [
  // 05 巴洛克华丽与浓墨重彩：半脸明暗、油画式的单一侧光
  { preset: "rembrandt", dir: "083_LuchinoVisconti", file: "film-02-frame-01.jpg", title: "路德维希" },
  // 09 浪漫柔光与复古色调：正脸、明亮均匀、几乎无硬影
  { preset: "butterfly", dir: "164_ShunjiIwai", file: "film-01-frame-01.jpg" },
  // 03 大地暖调：三分之四侧、柔和过渡
  { preset: "loop", dir: "056_Joe Wright", file: "film-03-frame-02.jpg", title: "傲慢与偏见" },
  // 01 黑色悬疑：面部中线附近硬切
  { preset: "split", dir: "005_DenisVilleneuve", file: "film-02-frame-02.jpg" },
  // 03 大地暖调：前上主光 + 柔和补光
  { preset: "clamshell", dir: "045_AngLee", file: "film-02-frame-03.jpg" },
  // 03 大地暖调：镜头所见较宽那侧受光
  { preset: "broad", dir: "058_Roger Deakins", file: "film-03-frame-01.jpg", title: "席德与南希" },
  // 01 黑色悬疑：窄侧受光，其余压暗
  { preset: "short", dir: "009_RomanPolanski", file: "film-01-frame-04.jpg", title: "罗斯玛丽的婴儿" },
  // 04 极简冷构：顶光把人物从黑暗里切出来
  { preset: "top", dir: "065_TsaiMing-liang", file: "film-03-frame-01.jpg" },
  // 02 霓虹黑色：逆光轮廓 + 镜头眩光
  { preset: "rim", dir: "021_RidleyScott", file: "film-01-frame-04.jpg", title: "决斗的人" },
  // 10 东方美学：障子窗透进来的柔光，大量留白
  { preset: "window", dir: "181_YasujiroOzu", file: "film-04-frame-01.jpg" },
  // 03 大地暖调：低位太阳在人物后方
  { preset: "sunset", dir: "041_TerrenceMalick", file: "film-04-frame-04.jpg" },
  // 01 黑色悬疑：冷蓝单光源，背景几乎全黑
  { preset: "lowkey", dir: "002_DavidFincher", file: "film-01-frame-03.jpg", title: "异形3" },
  // 01 黑色悬疑：洋红 / 青绿两个来源正面相撞
  { preset: "neon", dir: "006_NicolasWindingRefn", file: "02_neon_demon.jpg", title: "霓虹恶魔" },
  // 06 超现实梦幻：巴里·林登的纯烛光大厅
  { preset: "candle", dir: "101_StanleyKubrick", file: "film-03-frame-02.jpg" },
  // 04 极简冷构：光柱穿过昏暗室内
  { preset: "volumetric", dir: "061_AndreiTarkovsky", file: "film-04-frame-04.jpg" },
  // 07 动作史诗：正午硬光，人物拖出清晰长影
  { preset: "hard", dir: "124_AkiraKurosawa", file: "film-03-frame-01.jpg", title: "用心棒" },
  // 09 浪漫柔光：逆光柔化，皮肤没有硬边
  { preset: "soft", dir: "174_SofiaCoppola", file: "film-01-frame-02.jpg", title: "处女之死" },
];

function findDirectorDir(key) {
  for (const c of fs.readdirSync(SRC)) {
    if (!/^\d\d_/.test(c)) continue;
    const cdir = path.join(SRC, c);
    if (!fs.statSync(cdir).isDirectory()) continue;
    for (const d of fs.readdirSync(cdir)) {
      if (d.includes(key)) return { dir: path.join(cdir, d), category: c };
    }
  }
  return null;
}

function readJson(p) {
  if (!fs.existsSync(p)) return null;
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return null;
  }
}

/* 片名优先取 director-manifest.json 的 films[film-XX-1]，再退回 real_palettes */
function filmFromName(file, dir) {
  const m = /^film-(\d\d)-frame-(\d\d)/.exec(file);
  if (!m) return null;
  const idx = Number(m[1]) - 1;

  const manifest = readJson(path.join(dir, "assets", "references", "director-manifest.json"));
  const fromManifest = manifest?.films?.[idx];
  if (fromManifest?.title_zh) return fromManifest;

  const palette = readJson(path.join(dir, "assets", "color_palettes", "palette.json"));
  return palette?.real_palettes?.[idx] ?? null;
}

/* 分类目录名 01_黑色悬疑与冷调惊悚 → { id: "01", title: "黑色悬疑与冷调惊悚", short: "黑色悬疑" } */
function parseCategory(cat) {
  const m = /^(\d\d)_(.+)$/.exec(cat);
  if (!m) return { id: cat, title: cat, short: cat };
  const title = m[2];
  return { id: m[1], title, short: title.split("与")[0] };
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const records = [];
  let skipped = 0;

  for (const pick of PICKS) {
    const found = findDirectorDir(pick.dir);
    if (!found) {
      console.log(`  跳过 ${pick.preset}：找不到导演目录 ${pick.dir}`);
      skipped++;
      continue;
    }
    const { dir, category } = found;
    const srcFile = path.join(dir, "assets", "film_stills", pick.file);
    if (!fs.existsSync(srcFile)) {
      console.log(`  跳过 ${pick.preset}：找不到剧照 ${pick.file}`);
      skipped++;
      continue;
    }

    const meta = await sharp(srcFile).metadata();
    const target = path.join(OUT_DIR, `${pick.preset}.webp`);
    await sharp(srcFile)
      .resize({ width: 640, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(target);

    const palette = readJson(path.join(dir, "assets", "color_palettes", "palette.json"));
    const film = pick.title ? { title_zh: pick.title, year: null } : filmFromName(pick.file, dir);
    const directorZh = palette?.director?.name_zh ?? pick.dir.replace(/^\d+_/, "").split("_")[0];
    const directorEn = palette?.director?.name_en ?? "";
    const cat = parseCategory(category);

    const bytes = fs.statSync(target).size;
    records.push({
      preset: pick.preset,
      src: `/relight/stills/${pick.preset}.webp`,
      director: directorZh,
      directorEn,
      film: film?.title_zh ?? "",
      year: film?.year ?? null,
      categoryId: cat.id,
      category: cat.title,
      categoryShort: cat.short,
      w: Math.min(640, meta.width),
      h: Math.round((Math.min(640, meta.width) * meta.height) / meta.width),
      bytes,
    });
    console.log(
      `  ${pick.preset.padEnd(11)} [${cat.id} ${cat.short}] ← ${path.basename(dir).slice(0, 26).padEnd(26)} ${directorZh}《${film?.title_zh ?? "?"}》 ${(bytes / 1024).toFixed(0)}KB`
    );
  }

  const header = `/**
 * 自动生成，请勿手改 —— 由 scripts/build-relight-stills.mjs 产出。
 * 每个光型对应一帧真实电影剧照，素材补齐后重跑脚本即可。
 */

export type RelightStill = {
  /** public 下的图片路径 */
  src: string;
  director: string;
  directorEn: string;
  film: string;
  year: number | null;
  /** 该剧照所属的导演风格分类（素材目录的一级分类） */
  categoryId: string;
  category: string;
  categoryShort: string;
  w: number;
  h: number;
};

export type RelightStillCategory = {
  id: string;
  title: string;
  /** 标签用的短名（"黑色悬疑与冷调惊悚" → "黑色悬疑"） */
  short: string;
  /** 这个分类下有几束光 */
  count: number;
};

export const RELIGHT_STILLS: Record<string, RelightStill> = {
${records
  .map(
    (r) => `  ${r.preset}: {
    src: ${JSON.stringify(r.src)},
    director: ${JSON.stringify(r.director)},
    directorEn: ${JSON.stringify(r.directorEn)},
    film: ${JSON.stringify(r.film)},
    year: ${r.year ?? "null"},
    categoryId: ${JSON.stringify(r.categoryId)},
    category: ${JSON.stringify(r.category)},
    categoryShort: ${JSON.stringify(r.categoryShort)},
    w: ${r.w},
    h: ${r.h},
  },`
  )
  .join("\n")}
};

/** 按分类聚合，只保留有光型的分类，按编号排序 —— 直接给筛选标签用 */
export const RELIGHT_STILL_CATEGORIES: RelightStillCategory[] = ${JSON.stringify(
    [...new Map(records.map((r) => [r.categoryId, r])).values()]
      .map((r) => ({
        id: r.categoryId,
        title: r.category,
        short: r.categoryShort,
        count: records.filter((x) => x.categoryId === r.categoryId).length,
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    null,
    2
  ).replace(/\n/g, "\n")};
`;

  fs.writeFileSync(TS_OUT, header, "utf8");

  const total = records.reduce((s, r) => s + r.bytes, 0);
  console.log(
    `\n完成：${records.length} 张，${(total / 1024 / 1024).toFixed(2)} MB，跳过 ${skipped} 个`
  );
  console.log(`  图片 → ${OUT_DIR}`);
  console.log(`  映射 → ${TS_OUT}`);

  const cats = [...new Set(records.map((r) => `${r.categoryId} ${r.categoryShort}`))];
  console.log(`  分类 → ${cats.join(" / ")}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
