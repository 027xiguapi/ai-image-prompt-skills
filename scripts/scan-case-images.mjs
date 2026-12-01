// 扫描 github/ 下 8 个上游仓库，产出统一案例清单 out/case-images.json
// 用法：node scripts/scan-case-images.mjs
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const gh = join(root, "github");
const IMG_RE = /\.(jpg|jpeg|png|webp)$/i;

const CATS = ["photo", "handdrawn", "magazine", "knowledge", "figurine", "sticker", "illustration", "product", "comic"];
const RULES = [
  ["figurine", ["手办", "figurine", "盲盒", "公仔", "figure", "黏土", "扭蛋", "chibi", "q版", "3d"]],
  ["sticker", ["表情", "sticker", "emoji", "贴纸", "meme"]],
  ["comic", ["漫画", "comic", "manga", "分格", "条漫", "四格", "分镜", "storyboard"]],
  ["magazine", ["海报", "poster", "杂志", "封面", "cover", "广告", "advert", "kv", "banner", "typography"]],
  ["knowledge", ["信息图", "infographic", "图解", "科普", "流程图", "思维导图", "chart", "diagram", "知识", "document"]],
  ["product", ["产品", "product", "商品", "电商", "包装", "packaging", "e-commerce", "ecommerce"]],
  ["handdrawn", ["手绘", "hand-drawn", "sketch", "线稿", "水彩", "彩铅", "蜡笔", "drawing", "草图"]],
  ["photo", ["照片", "photo", "修复", "上色", "人像", "自拍", "selfie", "portrait", "retouch", "修图", "realism", "realistic"]],
  ["illustration", ["插画", "illustration", "画风", "art style", "绘画", "风格化", "art"]],
];

function categorize(text, fallback) {
  const t = (text || "").toLowerCase();
  for (const [cat, kws] of RULES) if (kws.some((k) => t.includes(k))) return cat;
  return fallback && CATS.includes(fallback) ? fallback : "illustration";
}

// gpt-image-2 官方 13 类 -> 本项目 9 类
const G2MAP = {
  "Architecture & Spaces": "product",
  "Brand & Logos": "product",
  "Characters & People": "illustration",
  "Charts & Infographics": "knowledge",
  "Documents & Publishing": "knowledge",
  "History & Classical Themes": "illustration",
  "Illustration & Art": "illustration",
  "Other Use Cases": "illustration",
  "Photography & Realism": "photo",
  "Posters & Typography": "magazine",
  "Products & E-commerce": "product",
  "Scenes & Storytelling": "comic",
  "UI & Interfaces": "knowledge",
};

const items = [];
const sources = [];
function addSource(id, name, repo, licence, note) {
  sources.push({ id, name, repo, licence, note });
}
function push(o) {
  if (!o.file || !existsSync(join(gh, o.file)) && !existsSync(o.file)) return;
  items.push(o);
}

const walk = (dir, out = []) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (IMG_RE.test(e.name)) out.push(p);
  }
  return out;
};

// ---------- 1. nano-banana（复用已有 references/picotrex） ----------
addSource("nano-banana", "Awesome-Nano-Banana-images", "https://github.com/PicoTrex/Awesome-Nano-Banana-images", "Apache-2.0", "PicoTrex 案例合集，缩略图为本地已有文件。");
{
  const idxPath = join(root, "references", "picotrex", "index.json");
  if (existsSync(idxPath)) {
    const idx = JSON.parse(readFileSync(idxPath, "utf8"));
    for (const c of idx.cases) {
      for (const t of c.thumbs) {
        push({
          id: t.replace(/\.webp$/, ""),
          source: "nano-banana",
          file: join("references", "cases", "nano-banana", t),
          title: c.title,
          author: c.author || "",
          prompt: c.prompt || "",
          category: CATS.includes(c.categories?.[0]) ? c.categories[0] : categorize(c.title, null),
          sourceUrl: c.source,
        });
      }
    }
  }
}

// ---------- 2. awesome-gpt-image-2 ----------
addSource("gpt-image-2", "awesome-gpt-image-2", "https://github.com/Anil-matcha/awesome-gpt-image-2", "见仓库 LICENSE", "GPT Image 2 案例合集，data/cases.json 为元数据。");
{
  const base = join(gh, "awesome-gpt-image-2-main", "awesome-gpt-image-2-main");
  const data = JSON.parse(readFileSync(join(base, "data", "cases.json"), "utf8"));
  const list = Array.isArray(data) ? data : data.cases || [];
  const imgs = join(base, "data", "images");
  for (const c of list) {
    if (!c || !c.image) continue;
    const name = String(c.image).replace(/^\/?images\//, "").replace(/^\//, "");
    const file = join("github", "awesome-gpt-image-2-main", "awesome-gpt-image-2-main", "data", "images", name);
    push({
      id: `case${c.id ?? ""}`,
      source: "gpt-image-2",
      file,
      title: c.title || name,
      author: c.sourceLabel || "",
      prompt: (c.prompt || "").replace(/\s+/g, " ").slice(0, 220),
      category: categorize(`${c.title} ${c.prompt}`, G2MAP[c.category] || null),
      sourceUrl: c.sourceUrl || "https://github.com/Anil-matcha/awesome-gpt-image-2",
    });
  }
}

// ---------- 3. awesome-gpt4o-images ----------
addSource("gpt4o", "awesome-gpt4o-images", "https://github.com/jamez-bondos/awesome-gpt4o-images", "CC BY 4.0", "GPT-4o 图像案例，cases/<n>/case.yml 为元数据。");
{
  const base = join(gh, "awesome-gpt4o-images-main", "awesome-gpt4o-images-main", "cases");
  if (existsSync(base)) {
    for (const d of readdirSync(base, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const cdir = join(base, d.name);
      const ymlPath = join(cdir, "case.yml");
      if (!existsSync(ymlPath)) continue;
      const yml = readFileSync(ymlPath, "utf8");
      const pick = (k) => {
        const m = yml.match(new RegExp(`^${k}:\\s*(.+)$`, "m"));
        return m ? m[1].trim().replace(/^["']|["']$/g, "") : "";
      };
      const img = pick("image");
      const yblock = yml.match(/^prompt:\s*\|([\s\S]*?)(?=\n[a-z_]+:\s|$)/m);
      const prompt = (yblock ? yblock[1] : pick("prompt")).replace(/\s+/g, " ").trim();
      if (!img) continue;
      push({
        id: `case-${d.name}`,
        source: "gpt4o",
        file: join("github", "awesome-gpt4o-images-main", "awesome-gpt4o-images-main", "cases", d.name, img),
        title: pick("title") || `案例 ${d.name}`,
        author: pick("author"),
        prompt: prompt.slice(0, 220),
        category: categorize(`${pick("title")} ${prompt}`, null),
        sourceUrl: "https://github.com/jamez-bondos/awesome-gpt4o-images",
      });
    }
  }
}

// ---------- 4. awesome-gpt-image-2-API-Prompts ----------
addSource("api-prompts", "awesome-gpt-image-2-prompts", "https://github.com/EvoLinkAI/awesome-gpt-image-2-API-and-Prompts", "CC0 1.0", "EvoLink 精选提示词库，README_zh-CN.md 提供中文标题与提示词。");
{
  const base = join(gh, "awesome-gpt-image-2-API-Prompts-main", "awesome-gpt-image-2-API-Prompts-main");
  const imgsDir = join(base, "images");
  if (existsSync(imgsDir)) {
    let readme = "";
    for (const f of ["README_zh-CN.md", "README.md"]) {
      const p = join(base, f);
      if (existsSync(p)) { readme = readFileSync(p, "utf8"); break; }
    }
    for (const d of readdirSync(imgsDir, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const files = readdirSync(join(imgsDir, d.name)).filter((f) => IMG_RE.test(f));
      if (!files.length) continue;
      const main = files.find((f) => /output/i.test(f)) || files[0];
      // README 里定位该案例块，取 alt 标题与提示词代码块
      let title = d.name.replace(/^[a-z]+_/, "").replace(/_/g, " ");
      let prompt = "";
      const at = readme ? readme.indexOf(`images/${d.name}/${main}`) : -1;
      if (at >= 0) {
        const seg = readme.slice(at, at + 4000);
        const alt = seg.match(/alt="([^"]+)"/);
        if (alt) title = alt[1].replace(/^GPT-Image-2 Prompt Example\s*-\s*/, "");
        const code = seg.match(/\*\*提示词[:：]\*\*\s*\n+```+\s*\n([\s\S]*?)```/);
        if (code) prompt = code[1].replace(/\s+/g, " ").trim();
      }
      push({
        id: d.name,
        source: "api-prompts",
        file: join("github", "awesome-gpt-image-2-API-Prompts-main", "awesome-gpt-image-2-API-Prompts-main", "images", d.name, main),
        title,
        author: "",
        prompt: prompt.slice(0, 220),
        category: categorize(`${title} ${d.name} ${prompt}`, null),
        sourceUrl: "https://github.com/EvoLinkAI/awesome-gpt-image-2-API-and-Prompts",
      });
    }
  }
}

// ---------- 5~8. 其余小仓库，直接按文件收录 ----------
const extras = [
  ["banana-pro", "awesome-nano-banana-pro-prompts", "https://github.com/awesome-nano-banana-pro/awesome-nano-banana-pro-prompts", "见仓库 LICENSE", join("github", "awesome-nano-banana-pro-prompts-main")],
  ["nanobanana-pro", "awesome-nanobanana-pro", "https://github.com/nanobanana-pro/awesome-nanobanana-pro", "见仓库 LICENSE", join("github", "awesome-nanobanana-pro-main")],
  ["gpt-image-2-small", "awesome-gpt-image-2(小包)", "https://github.com/Anil-matcha/awesome-gpt-image-2", "见仓库 LICENSE", join("github", "awesome-gpt-image-2-main-small")],
  ["baoyu", "baoyu-skills 截图", "https://github.com/JimLiu/baoyu-skills", "MIT", join("github", "baoyu-skills-main")],
];
for (const [id, name, repo, licence, dir] of extras) {
  addSource(id, name, repo, licence, "仓库内示例图/截图，按文件名收录。");
  if (!existsSync(dir)) continue;
  let n = 0;
  for (const p of walk(dir)) {
    n++;
    const rel = relative(gh, p).split("\\").join("/");
    const base = rel.split("/").pop().replace(IMG_RE, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
    const idName = `${id}-${String(n).padStart(3, "0")}${base ? "-" + base : ""}`;
    push({
      id: idName,
      source: id,
      file: join("github", rel),
      title: rel.split("/").pop().replace(IMG_RE, ""),
      author: "",
      prompt: "",
      category: categorize(rel, null),
      sourceUrl: repo,
    });
  }
}

const byCat = {};
for (const i of items) byCat[i.category] = (byCat[i.category] ?? 0) + 1;
const bySource = {};
for (const i of items) bySource[i.source] = (bySource[i.source] ?? 0) + 1;

writeFileSync(join(root, "out", "case-images.json"), `${JSON.stringify({ sources, count: items.length, bySource, byCategory: byCat, items }, null, 0)}\n`, "utf8");
console.log(`扫描完成：${items.length} 张`);
for (const [k, v] of Object.entries(bySource)) console.log(`  ${k}: ${v}`);
console.log("分类：", Object.entries(byCat).map(([k, v]) => `${k} ${v}`).join(" / "));
