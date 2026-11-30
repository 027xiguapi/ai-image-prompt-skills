// 从 handraw-style 的图鉴文档生成 references/manifest.json
// 用法：node scripts/build-references.mjs [图鉴文档路径]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const listPath = process.argv[2] ?? join(root, "out", "handraw-LAYOUTS.md");
if (!existsSync(listPath)) {
  console.error(`找不到图鉴文档：${listPath}`);
  process.exit(1);
}

const text = readFileSync(listPath, "utf8");

const CATEGORIES = {
  "social-cards": { id: "social", title: "社媒卡", aspect: "3:4", specId: "SP-02", actionId: "A-001" },
  infographics: { id: "infographic", title: "信息图", aspect: "9:16", specId: "SP-03", actionId: "A-001" },
  "comic-storyboards": { id: "comic", title: "漫画分镜", aspect: "3:4", specId: "SP-02", actionId: "A-001" },
  "ip-characters": { id: "ip", title: "IP 设计", aspect: "1:1", specId: "SP-01", actionId: "A-001" },
  ecommerce: { id: "ecommerce", title: "电商", aspect: "1:1", specId: "SP-01", actionId: "A-002" },
};

// 少数类型的比例/动作与所属分类默认值不同，单独覆盖
const OVERRIDES = {
  "SC-023": { aspect: "4:5", specId: "SP-05" },
  "EC-024": { aspect: "16:9", specId: "SP-04" },
};

// 一个单元格形如：<img src='images/layouts/<cat>/<CODE>.webp' width='260' alt='CODE 标题'><br>**CODE** · 标题<br><details>...<br>描述</details>
const CELL = /<img src='images\/layouts\/([^/']+)\/([A-Z]{2}-\d{3})\.webp'[^>]*alt='([^']*)'><br>\*\*([A-Z]{2}-\d{3})\*\* · ([^<]+)<br><details>[\s\S]*?<br>([\s\S]*?)<\/details>/g;

const types = [];
for (const m of text.matchAll(CELL)) {
  const [, catDir, code, alt, code2, title, rawDesc] = m;
  if (!CATEGORIES[catDir] || code !== code2) continue;
  const cat = CATEGORIES[catDir];
  const desc = rawDesc.replace(/\s+/g, " ").replace(/^小红书(信息图|漫画|电商)?。排版：/, "").trim();
  const override = OVERRIDES[code] ?? {};
  types.push({
    code,
    category: cat.id,
    title: title.trim(),
    aspect: override.aspect ?? cat.aspect,
    specId: override.specId ?? cat.specId,
    actionId: override.actionId ?? cat.actionId,
    file: `${catDir}-${code}.webp`,
    desc: desc.length > 120 ? `${desc.slice(0, 118)}…` : desc,
    keywords: keywordOf(title, cat.title),
  });
}

function keywordOf(title, catTitle) {
  const base = title.replace(/[（(].*?[)）]/g, "").replace(/(型|式|风格|版|卡片|图)$/, "");
  return [catTitle, base.slice(0, 8)].filter(Boolean);
}

const CAT_ORDER = Object.keys(CATEGORIES);
types.sort((a, b) => {
  const ca = CAT_ORDER.findIndex((d) => CATEGORIES[d].id === a.category);
  const cb = CAT_ORDER.findIndex((d) => CATEGORIES[d].id === b.category);
  return ca - cb || a.code.localeCompare(b.code, "en");
});
const categories = Object.values(CATEGORIES).map((c) => ({
  id: c.id,
  title: c.title,
  count: types.filter((t) => t.category === c.id).length,
}));

const manifest = {
  version: "0.5.0",
  source: {
    name: "handraw-style",
    author: "yang0",
    repo: "https://github.com/yang0/handraw-style",
    licence: "可自由使用、修改、商用；须保留作者 yang0 与原仓库地址",
  },
  note: "预览图为版式结构参考，画风与配色仍由本项目的风格/主题编号决定。",
  categories,
  types,
};

writeFileSync(join(root, "references", "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
console.log(`已生成 manifest：${types.length} 个类型 / ${categories.length} 个分类`);
for (const c of categories) console.log(`  ${c.title}: ${c.count}`);
