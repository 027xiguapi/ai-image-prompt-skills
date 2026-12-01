#!/usr/bin/env node
/**
 * 把 562 条「无正文样张」转成模板条目，产出 references/templates/11-samples.json。
 *
 * 与 convert-cases-to-templates.mjs 的区别：
 *   - 那个脚本转的是「上游自带 prompt」的 1117 条案例，正文用上游原文；
 *   - 本脚本转的是「上游没写 prompt」的 562 条样张，正文取自 references/cases/sample-bodies.json
 *     （看联系表逐张撰写的可复用提示词）。
 *
 * 结构 / 光线 / 配色：优先从正文文字推断，命中不到就用 sharp 读图统计；都记 derived 来源。
 * 画幅由原图宽高算出。排序与字段对齐 10-cases.json，保证 build-library-skill 能直接吃。
 *
 * 用法：
 *   node scripts/convert-samples-to-templates.mjs            # 生成
 *   node scripts/convert-samples-to-templates.mjs --check    # 只统计不写盘
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");
const checkOnly = process.argv.includes("--check");

const CASES = JSON.parse(readFileSync(join(repoRoot, "references", "cases", "index.json"), "utf8"));
const BODIES = JSON.parse(readFileSync(join(repoRoot, "references", "cases", "sample-bodies.json"), "utf8")).bodies;
const CONVERTED = new Set(JSON.parse(readFileSync(join(repoRoot, "references", "templates", "10-cases.json"), "utf8")).items.map((i) => i.code));

const CASE_DEFAULTS = {
  illustration: { actionId: "A-001", specId: "SP-01" },
  knowledge: { actionId: "A-001", specId: "SP-03" },
  handdrawn: { actionId: "A-001", specId: "SP-02" },
  sticker: { actionId: "A-001", specId: "SP-01" },
  magazine: { actionId: "A-001", specId: "SP-03" },
  figurine: { actionId: "A-001", specId: "SP-01" },
  photo: { actionId: "A-002", specId: "SP-02" },
  comic: { actionId: "A-001", specId: "SP-02" },
  product: { actionId: "A-002", specId: "SP-01" },
};
const CASE_CATEGORY_TITLE = {
  illustration: "插画", knowledge: "知识图解", handdrawn: "手绘", sticker: "表情",
  magazine: "杂志海报", figurine: "3D 手办", photo: "照片", comic: "漫画", product: "产品",
};
const ASPECT_SPEC = { "1:1": "SP-01", "3:4": "SP-02", "9:16": "SP-03", "16:9": "SP-04", "4:3": "SP-04", "4:5": "SP-05", "2:3": "SP-05" };

function gcd(a, b) { return b === 0 ? a : gcd(b, a % b); }
function aspectOf(w, h) {
  if (!w || !h) return { aspect: "1:1", specId: "SP-01" };
  const g = gcd(w, h);
  const raw = `${Math.round(w / g)}:${Math.round(h / g)}`;
  const r = w / h;
  const near = Math.abs(r - 1) < 0.02 ? "1:1"
    : Math.abs(r - 0.75) < 0.03 ? "3:4"
    : Math.abs(r - 1.333) < 0.05 ? "4:3"
    : Math.abs(r - 1.777) < 0.06 ? "16:9"
    : Math.abs(r - 0.8) < 0.04 ? "4:5"
    : Math.abs(r - 0.5625) < 0.03 ? "9:16"
    : raw;
  return { aspect: near, specId: ASPECT_SPEC[near] ?? "" };
}

function inferStructure(text) {
  const rules = [
    [/对角线|斜向构图|倾斜/, "对角线构图"], [/破框|越界|冲出画面/, "主体破框"],
    [/九宫格|9\s*宫格|3×3|3x3/, "九宫格"], [/四格|2×2|2x2/, "四格等分"],
    [/三栏|三列|三联/, "三栏并列"], [/双栏|两栏|左右对比|对照/, "左右双栏"],
    [/上下|上文下图|看板|条幅/, "上下分区"], [/满版|全幅|铺满/, "满版铺满"],
    [/居中|中心构图|对称/, "主体居中"], [/留白|极简|大量空白/, "大面积留白"],
    [/网格|拼贴|多图|拼板/, "网格拼贴"], [/前景|景深|虚化/, "前景虚化"],
  ];
  for (const [re, label] of rules) if (re.test(text)) return label;
  return "";
}
function inferLightText(text) {
  const rules = [
    [/逆光|背光/, "逆光"], [/侧光|侧逆光/, "侧光"], [/顶光|俯光/, "顶光"],
    [/柔光|柔和|漫射/, "柔光"], [/硬光|直射|强对比/, "硬光"], [/低调|暗调|夜景/, "低调暗部"],
    [/高调|明亮|清新/, "高调明亮"], [/棚拍|影棚|studio/i, "棚拍布光"], [/自然光|日光|阳光|白天/, "自然光"],
    [/夕|黄昏|暖光/, "暖调侧逆光"], [/发光|自发光|荧光/, "自发光"],
  ];
  for (const [re, label] of rules) if (re.test(text)) return label;
  return "";
}
function inferPaletteText(text) {
  const rules = [
    [/莫兰迪|灰调|低饱和/, "低饱和灰调"], [/高饱和|浓郁|鲜艳/, "高饱和"],
    [/黑白|单色|线稿/, "黑白 / 单色"], [/马卡龙|粉彩|奶油/, "马卡龙粉彩"],
    [/复古|怀旧|胶片/, "复古胶片"], [/赛博|霓虹/, "赛博霓虹"],
    [/大地色|土色|棕/, "大地色"], [/渐变/, "渐变"], [/电蓝|荧光蓝/, "电蓝"],
  ];
  for (const [re, label] of rules) if (re.test(text)) return label;
  return "";
}

async function imageMood(path) {
  const sharp = (await import("sharp")).default;
  const { data } = await sharp(path).resize(32, 32, { fit: "inside" }).raw().toBuffer({ resolveWithObject: true });
  let lum = 0, sat = 0, n = 0, contrastSq = 0;
  const hueBins = new Array(12).fill(0);
  const lums = [];
  for (let i = 0; i < data.length; i += 3) {
    const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    lums.push(l); lum += l; sat += mx === 0 ? 0 : (mx - mn) / mx; n += 1;
    let h = 0;
    if (mx === r) h = ((g - b) / (mx - mn || 1) + 6) % 6;
    else if (mx === g) h = (b - r) / (mx - mn || 1) + 2;
    else h = (r - g) / (mx - mn || 1) + 4;
    hueBins[Math.min(11, Math.max(0, Math.round(h / 6 * 12))) % 12] += mx - mn > 0.08 ? 1 : 0;
  }
  lum /= n; sat /= n;
  const mean = lums.reduce((a, b) => a + b, 0) / lums.length;
  for (const l of lums) contrastSq += (l - mean) ** 2;
  const contrast = Math.sqrt(contrastSq / lums.length);
  const light = lum > 0.72 ? "高调明亮" : lum < 0.34 ? "低调暗部" : contrast > 0.26 ? "强对比硬光" : "中间调柔光";
  const warm = hueBins.slice(0, 3).reduce((a, b) => a + b, 0) + hueBins.slice(10).reduce((a, b) => a + b, 0);
  const cool = hueBins.slice(5, 10).reduce((a, b) => a + b, 0);
  const colored = warm + cool || 1;
  const palette = sat < 0.1 && contrast < 0.3 ? "黑白 / 低饱和"
    : sat < 0.22 ? (warm / colored > 0.6 ? "暖色 · 低饱和" : cool / colored > 0.6 ? "冷色 · 低饱和" : "中性灰调")
    : (warm / colored > 0.6 ? "暖色 · 高饱和" : cool / colored > 0.6 ? "冷色 · 高饱和" : "冷暖对比");
  return { light, palette, stats: { lum: Number(lum.toFixed(3)), sat: Number(sat.toFixed(3)), contrast: Number(contrast.toFixed(3)) } };
}

const sourceById = new Map(CASES.sources.map((s) => [s.id, s]));
const items = [];
const missing = [];
for (let i = 0; i < CASES.items.length; i++) {
  const item = CASES.items[i];
  const code = `CS-${String(i + 1).padStart(4, "0")}`;
  if (String(item.prompt || "").trim() || CONVERTED.has(code)) continue;   // 只处理无正文样张
  const body = String(BODIES[code] ?? "").trim();
  if (!body) { missing.push(code); continue; }

  const fallback = CASE_DEFAULTS[item.category] ?? { actionId: "A-001", specId: "SP-01" };
  const { aspect, specId } = aspectOf(item.w, item.h);
  const categoryTitle = CASE_CATEGORY_TITLE[item.category] ?? item.category;
  const src = sourceById.get(item.source) ?? {};
  const sourceName = src.name ?? item.source ?? "";

  const structureText = inferStructure(body);
  const lightText = inferLightText(body);
  const paletteText = inferPaletteText(body);

  let mood = null;
  const imgPath = join(repoRoot, "references", item.file);
  if (existsSync(imgPath)) {
    try { mood = await imageMood(imgPath); } catch (err) { console.warn(`读图失败 ${item.file}：${err.message}`); }
  }

  items.push({
    code,
    title: item.title,
    desc: `${categoryTitle}样张 · ${sourceName}${item.author ? ` / ${item.author}` : ""}，正文为看图标注的可复用提示词，可直接当模板复用。`,
    structure: structureText || "按原图构图",
    light: lightText || mood?.light || "按原图光线",
    palette: paletteText || mood?.palette || "按原图配色",
    aspect,
    specId: specId || fallback.specId,
    actionId: fallback.actionId,
    template: body,
    keywords: [...new Set([categoryTitle, structureText, paletteText, sourceName].filter(Boolean))].slice(0, 5),
    caseCategory: item.category,
    image: item.file,
    sourceName,
    author: item.author ?? "",
    sourceUrl: item.sourceUrl ?? "",
    derived: {
      structure: structureText ? "text" : "default",
      light: lightText ? "text" : mood ? "image" : "default",
      palette: paletteText ? "text" : mood ? "image" : "default",
      body: "看图标注",
    },
    mood,
  });
}

if (missing.length) {
  console.error(`缺少 ${missing.length} 条正文，例如 ${missing.slice(0, 10).join(", ")}`);
  process.exit(1);
}

const doc = {
  kind: "sample-derived",
  category: "case",
  title: "样张转模板",
  prefix: "CS",
  derived: true,
  note: "template 字段为看图标注的可复用提示词（非上游原文）；structure/light/palette 优先看正文文字，其次读图统计，derived 字段标注来源。",
  source: CASES.sources.map((s) => s.name).filter(Boolean),
  generatedAt: new Date().toISOString(),
  count: items.length,
  inference: {
    structure: items.filter((i) => i.derived.structure === "text").length,
    light: items.filter((i) => i.derived.light !== "default").length,
    palette: items.filter((i) => i.derived.palette !== "default").length,
  },
  items,
};

const outPath = join(repoRoot, "references", "templates", "11-samples.json");
if (!checkOnly) writeFileSync(outPath, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
console.log(JSON.stringify({ ok: true, written: checkOnly ? "（--check 未写盘）" : "references/templates/11-samples.json", count: items.length, inference: doc.inference }, null, 2));
