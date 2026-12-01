#!/usr/bin/env node
/**
 * 解析上游 handraw-style 的 LAYOUTS.md，把 170 条版式的官方排版提示词抽出来。
 *
 * 产物：
 *   references/layouts/<CODE>.md        每条一份（对齐上游 layouts/SC-001.md 的形态）
 *   references/layouts-prompts.json     汇总表 { code, title, category, prompt }
 *
 * 用法：
 *   node scripts/sync-handraw-layouts.mjs                 # 读 out/handraw-LAYOUTS.md
 *   node scripts/sync-handraw-layouts.mjs --file <path>     # 指定本地图鉴文件
 *   node scripts/sync-handraw-layouts.mjs --fetch          # 本地没有时尝试从 raw.githubusercontent 拉
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");
const SOURCE_URL = "https://raw.githubusercontent.com/yang0/handraw-style/main/LAYOUTS.md";

const fileFlag = process.argv.indexOf("--file");
const fetchFlag = process.argv.includes("--fetch");
let srcPath = fileFlag > -1 ? resolve(process.argv[fileFlag + 1]) : join(repoRoot, "out", "handraw-LAYOUTS.md");

if (!existsSync(srcPath)) {
  if (!fetchFlag) {
    console.error(`找不到 ${srcPath}\n先手工保存上游 LAYOUTS.md 到这里，或加 --fetch 让脚本自己拉。`);
    process.exit(1);
  }
  const { mkdirSync: mk } = await import("node:fs");
  mk(dirname(srcPath), { recursive: true });
  const res = await fetch(SOURCE_URL);
  if (!res.ok) {
    console.error(`拉取失败：HTTP ${res.status}（可用浏览器打开 ${SOURCE_URL} 后另存为 ${srcPath}）`);
    process.exit(1);
  }
  writeFileSync(srcPath, await res.text());
  console.log(`已下载 ${SOURCE_URL} -> ${srcPath}`);
}

const raw = readFileSync(srcPath, "utf8");
const CATEGORY_TITLE = {
  "social-cards": "社媒卡",
  infographics: "信息图",
  "comic-storyboards": "漫画分镜",
  "ip-characters": "IP 设计",
  ecommerce: "电商",
  logo: "Logo 设计",
};

/** 单元格：<img src='images/layouts/<cat>/<CODE>.webp' ... alt='CODE 标题'><br>**CODE** · 标题<br><details><summary>…</summary><br>正文</details> */
const CELL =
 /<img src='images\/layouts\/([^/']+)\/([A-Z]{2}-\d{3})\.webp'[^>]*alt='([^']*)'><br>\*\*([A-Z]{2}-\d{3})\*\* · ([^<]+)<br><details>(?:<summary>[^<]*<\/summary>)?(?:<br>)?([\s\S]*?)<\/details>/g;

function decode(text) {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

/** 正文清洗：<br> 变真实换行，去掉 HTML 残留与 summary，压掉多余空行 */
function cleanBody(text) {
  return decode(text)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("查看排版提示词"))
    .join("\n")
    .trim();
}

const entries = [];
for (const m of raw.matchAll(CELL)) {
  const [, catDir, code, alt, code2, titleRaw, body] = m;
  if (code !== code2) continue;
  const prompt = cleanBody(body);
  if (!prompt) continue;
  entries.push({
    code,
    title: decode(titleRaw).replace(new RegExp(`^${code}\\s*`), "").trim() || decode(titleRaw).trim(),
    category: catDir,
    categoryTitle: CATEGORY_TITLE[catDir] ?? catDir,
    prompt,
  });
}

const seen = new Set();
const unique = entries.filter((e) => {
  if (seen.has(e.code)) return false;
  seen.add(e.code);
  return true;
});

// 与项目 manifest 对账：少哪些、多哪些
let expected = [];
const manifestPath = join(repoRoot, "references", "manifest.json");
if (existsSync(manifestPath)) {
  expected = JSON.parse(readFileSync(manifestPath, "utf8")).types.map((t) => t.code);
}
const missing = expected.filter((code) => !seen.has(code));
const extra = unique.filter((e) => !expected.includes(e.code)).map((e) => e.code);

if (unique.length === 0) {
  console.error(`解析出 0 条，文件格式可能变了：${srcPath}`);
  process.exit(1);
}

// 落盘：一码一文件 + 一张汇总表
const layoutsDir = join(repoRoot, "references", "layouts");
mkdirSync(layoutsDir, { recursive: true });
for (const e of unique) {
  const md = [
    `# ${e.code} · ${e.title}`,
    "",
    `- 分类：${e.categoryTitle}（${e.category}）`,
    `- 来源：handraw-style LAYOUTS.md`,
    "",
    "## 排版提示词（官方原文）",
    "",
    e.prompt,
    "",
  ].join("\n");
  writeFileSync(join(layoutsDir, `${e.code}.md`), md, "utf8");
}

const out = {
  version: "1.0",
  source: SOURCE_URL,
  sourceFile: relative(repoRoot, srcPath).split(sep).join("/"),
  parsedAt: new Date().toISOString(),
  count: unique.length,
  missingFromManifest: missing,
  extraNotInManifest: extra,
  entries: unique,
};
writeFileSync(join(repoRoot, "references", "layouts-prompts.json"), `${JSON.stringify(out, null, 2)}\n`, "utf8");

console.log(
  JSON.stringify(
    {
      ok: true,
      parsed: unique.length,
      manifestExpected: expected.length,
      missing: missing.length,
      extra: extra.length,
      perCategory: Object.fromEntries([...new Set(unique.map((e) => e.categoryTitle))].map((c) => [c, unique.filter((e) => e.categoryTitle === c).length])),
      avgPromptChars: Math.round(unique.reduce((s, e) => s + e.prompt.length, 0) / unique.length),
      out: "references/layouts-prompts.json + references/layouts/<CODE>.md",
    },
    null,
    2,
  ),
);
