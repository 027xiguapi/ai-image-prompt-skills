// 生成模板预览图计划：从 references/templates 9 个分类读取条目，合成文生图预览提示词。
// 用法：
//   node scripts/plan-template-previews.mjs --pilot   每类 2 张试点
//   node scripts/plan-template-previews.mjs --all      全量 191 张
// 输出：references/templates/preview-plan.json
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const tplDir = join(repoRoot, "references", "templates");
const outDir = join(tplDir, "preview");

const FILES = [
  "comic.json",
  "figurine.json",
  "handdrawn.json",
  "illustration.json",
  "knowledge.json",
  "magazine.json",
  "photo.json",
  "product.json",
  "sticker.json",
];

// 各分类在无参考图时使用的示意主体（模板正文里的 {主体}/{角色} 占位不直接进提示词）
const SUBJECT = {
  comic: "原创卡通角色的小场景",
  figurine: "原创三头身 Q 版角色公仔",
  handdrawn: "日常静物与小物件",
  illustration: "柔和自然风景与植物",
  knowledge: "抽象概念层级示意",
  magazine: "时尚人物半身肖像",
  photo: "复古胶片质感人物肖像",
  product: "简洁包装的日用商品",
  sticker: "圆脸原创角色表情",
};

// 画幅 → 像素（长边 768~1024，保持模板比例）
const SIZE = {
  "1:1": [768, 768],
  "3:4": [768, 1024],
  "4:5": [816, 1024],
  "2:3": [683, 1024],
  "3:2": [1024, 683],
  "4:3": [1024, 768],
  "16:9": [1024, 576],
  "9:16": [576, 1024],
};

function composePrompt(doc, item) {
  const subject = SUBJECT[doc.category] ?? "示意主体";
  const kw = (item.keywords ?? []).join("、");
  const textNote = ["knowledge", "magazine", "sticker", "comic"].includes(doc.category)
    ? "标题、标签只留空白框位，画面不出现任何可读文字、字母、数字或伪文字。"
    : "画面无水印、无任何文字、字母或数字。";
  return [
    `视觉样片：${subject}。`,
    `${item.desc}`,
    `构图：${item.structure}。`,
    `光线：${item.light}。`,
    `配色：${item.palette}。`,
    `关键词：${kw}。`,
    `${item.aspect} 画幅；${textNote}作为该提示词模板的示意预览，风格统一干净。`,
  ].join("");
}

const mode = process.argv.includes("--all") ? "all" : "pilot";
const plan = [];

for (const file of FILES) {
  const doc = JSON.parse(readFileSync(join(tplDir, file), "utf8"));
  const items = doc.items;
  const picked = mode === "pilot" ? [items[0], items[1]].filter(Boolean) : items;
  for (const item of picked) {
    const webpPath = join(outDir, `${item.code}.webp`);
    if (mode === "all" && existsSync(webpPath)) continue; // 已生成的试点图不重复出图
    const [w, h] = SIZE[item.aspect] ?? SIZE["3:4"];
    plan.push({
      code: item.code,
      category: doc.category,
      title: item.title,
      aspect: item.aspect,
      width: w,
      height: h,
      prompt: composePrompt(doc, item),
      outFile: join(outDir, `${item.code}.webp`),
    });
  }
}

mkdirSync(outDir, { recursive: true });
const planPath = join(repoRoot, "scripts", ".preview", "preview-plan.json");
mkdirSync(dirname(planPath), { recursive: true });
writeFileSync(planPath, JSON.stringify({ mode, count: plan.length, items: plan }, null, 2));
console.log(JSON.stringify({ mode, count: plan.length, planPath }, null, 2));
