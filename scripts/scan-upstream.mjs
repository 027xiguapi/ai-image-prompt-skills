// 扫描上游提示词合集，抽出候选条目（标题 / 描述 / 配图 / 提示词开头）
// 用法：node scripts/scan-upstream.mjs
// 输出：out/upstream/candidates.json（供人工挑选与归类，不进仓库）
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const dir = join(root, "out", "upstream");
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".md")) : [];
const REPO = { "zerolu.md": "ZeroLu/awesome-nanobanana-pro", "picotrex.md": "PicoTrex/Awesome-Nano-Banana-images", "evolink.md": "Evolink-AI/awesome-gpt-image-2-API-Prompts", "bondos.md": "jamez-bondos/awesome-gpt4o-images" };

const KEYWORDS = {
  photo: ["photo edit", "restor", "retouch", "portrait", "selfie", "照片", "修图", "还原", "写真"],
  handdrawn: ["hand-drawn", "handdrawn", "sketch", "doodle", "手绘", "草图", "涂鸦", "线稿"],
  magazine: ["poster", "magazine", "cover", "editorial", "海报", "杂志", "封面", "大片"],
  knowledge: ["infographic", "education", "knowledge", "diagram", "explainer", "知识", "图解", "科普", "教学"],
  figurine: ["figurine", "3d", "collectible", "blind box", "statue", "figure", "手办", "盲盒", "3d"],
  sticker: ["sticker", "emoji", "表情", "贴纸", "表情包"],
  illustration: ["illustration", "illustrated", "art style", "painting", "watercolor", "插画", "绘", "画风"],
  product: ["product", "e-commerce", "ecommerce", "packaging", "商品", "产品", "电商", "包装"],
  comic: ["comic", "manga", "漫画", "分格", "条漫"],
};

const out = [];
for (const f of files) {
  const raw = readFileSync(join(dir, f), "utf8");
  const repo = REPO[f] ?? f;
  // 以 ### 标题切块
  const parts = raw.split(/^###\s+/gm).slice(1);
  for (const part of parts) {
    const titleLine = part.split("\n")[0].trim();
    if (!titleLine || titleLine.length > 90) continue;
    const body = part.slice(titleLine.length);
    const img =
      body.match(/<img[^>]*src=['"]([^'"]+)['"]/) ??
      body.match(/!\[[^\]]*\]\(([^)]+)\)/);
    const desc =
      body.match(/^\s*(?:<[^>]+>\s*)*\*([^*\n]{12,140})\*/m)?.[1]?.trim() ??
      body.match(/^\s*>\s*([^\n]{12,140})/m)?.[1]?.trim() ??
      "";
    const code = body.match(/```[a-z]*\n([\s\S]{20,400}?)```/);
    const prompt = code ? code[1].replace(/\s+/g, " ").slice(0, 260) : "";
    const lower = `${titleLine} ${desc}`.toLowerCase();
    const cats = Object.entries(KEYWORDS)
      .filter(([, kws]) => kws.some((k) => lower.includes(k)))
      .map(([c]) => c);
    out.push({ repo, title: titleLine.replace(/^\d+(\.\d+)?\.?\s*/, ""), desc, img: img?.[1] ?? "", prompt, cats });
  }
}

writeFileSync(join(dir, "candidates.json"), JSON.stringify(out, null, 1), "utf8");
const stat = {};
for (const e of out) {
  const k = e.cats[0] ?? "none";
  stat[k] = (stat[k] ?? 0) + 1;
}
console.log(`候选 ${out.length} 条；按首个匹配分类：`);
for (const [k, v] of Object.entries(stat)) console.log(`  ${k}: ${v}`);
console.log(`有配图 ${out.filter((e) => e.img).length} 条`);
