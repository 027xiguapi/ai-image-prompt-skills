// 生成 references/picotrex/index.json：案例编号 / 标题 / 作者 / 缩略图 / 提示词摘要 / 自动分类
// 用法：node scripts/build-picotrex-index.mjs
// 注意：上游有两套编号 images/caseN 与 images/pro_caseN，文件名分别落成 case-0NN.webp / pro-case-0NN.webp
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const casesPath = join(root, "out", "picotrex-cases.json");
const dir = join(root, "references", "picotrex");
if (!existsSync(casesPath)) {
  console.error("先跑 node scripts/scan-picotrex.mjs");
  process.exit(1);
}
const cases = JSON.parse(readFileSync(casesPath, "utf8"));
const thumbs = new Set(readdirSync(dir).filter((f) => f.endsWith(".webp")));

const RULES = [
  ["figurine", ["手办", "figurine", "盲盒", "3d", "公仔", "figure", "黏土", "模型", "扭蛋"]],
  ["sticker", ["表情", "sticker", "emoji", "贴纸", "q 版表情"]],
  ["comic", ["漫画", "comic", "manga", "分格", "条漫", "四格", "分镜"]],
  ["magazine", ["海报", "poster", "杂志", "封面", "cover", "广告", "kv", "banner"]],
  ["knowledge", ["信息图", "infographic", "图解", "科普", "流程图", "思维导图", "chart", "diagram", "知识"]],
  ["product", ["产品", "product", "商品", "电商", "包装", "packaging", "e-commerce"]],
  ["handdrawn", ["手绘", "hand-drawn", "sketch", "线稿", "水彩", "彩铅", "蜡笔", "drawing", "草图"]],
  ["photo", ["照片", "photo", "修复", "上色", "人像", "自拍", "selfie", "portrait", "retouch", "修图"]],
  ["illustration", ["插画", "illustration", "画风", "art style", "绘画", "风格化"]],
];

function categorize(text) {
  const t = text.toLowerCase();
  const hit = [];
  for (const [cat, kws] of RULES) if (kws.some((k) => t.includes(k))) hit.push(cat);
  return hit.length ? hit : ["illustration"];
}

// 与 import-picotrex-images.ps1 的命名规则保持一致
function namesFor(c) {
  const first = c.outputs[0].src.match(/images\/(pro_)?case([0-9]+)\//);
  if (!first) return [];
  const pro = first[1] ? "pro-" : "";
  const num = String(Number(first[2])).padStart(3, "0");
  const id = `${pro}${num}`;
  return c.outputs.length > 1
    ? Array.from({ length: c.outputs.length }, (_, i) => [`${pro}case-${num}-${i + 1}.webp`, `${id}-${i + 1}`])
    : [[`${pro}case-${num}.webp`, id]];
}

const out = [];
for (const c of cases) {
  const pairs = namesFor(c);
  const have = pairs.filter(([f]) => thumbs.has(f));
  if (!have.length) continue;
  const title = c.title.replace(/（by\s*@[^）]*）。?/g, "").replace(/\(by\s*@[^)]*\)/g, "").trim();
  out.push({
    id: have[0][1].replace(/-\d+$/, ""),
    no: c.no,
    title,
    author: c.author,
    thumbs: have.map(([f]) => f),
    categories: categorize(`${title} ${c.prompt}`),
    prompt: c.prompt.replace(/\s+/g, " ").slice(0, 220),
    source: "https://github.com/PicoTrex/Awesome-Nano-Banana-images",
  });
}

const byCat = {};
for (const c of out) for (const k of c.categories) byCat[k] = (byCat[k] ?? 0) + 1;

writeFileSync(
  join(dir, "index.json"),
  `${JSON.stringify({
    source: {
      name: "Awesome-Nano-Banana-images",
      author: "PicoTrex",
      repo: "https://github.com/PicoTrex/Awesome-Nano-Banana-images",
      licence: "Apache-2.0（仓库 LICENSE）",
      note: "仅保存压到长边 560 的缩略图用于版式参考，原图与完整提示词请回上游仓库查看。",
    },
    count: out.length,
    categories: byCat,
    cases: out,
  }, null, 2)}\n`,
  "utf8"
);
console.log(`索引完成：${out.length} 个案例，缩略图 ${out.reduce((n, c) => n + c.thumbs.length, 0)} 张`);
for (const [k, v] of Object.entries(byCat).sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${v}`);
