#!/usr/bin/env node
/**
 * 把「上游作品自带 prompt」的案例转成模板条目，产出 references/templates/10-cases.json。
 *
 * 只转有 prompt 的：没有正文的案例只能看图，留在案例里当样张。
 * 正文直接用上游原文；结构从文字推断；光线与配色优先看文字，文字没写就用图片统计
 * （sharp 缩到 32px 取平均亮度 / 对比 / 饱和度 / 色相分布），并标 derived=true。
 *
 * 用法：
 *   node scripts/convert-cases-to-templates.mjs           # 全量转换（含读图，约一两分钟）
 *   node scripts/convert-cases-to-templates.mjs --check   # 只统计不写盘
 *   ... --no-images                                        # 跳过读图，只用文字推断
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");
const checkOnly = process.argv.includes("--check");
const noImages = process.argv.includes("--no-images");

const CASES = JSON.parse(readFileSync(join(repoRoot, "references", "cases", "index.json"), "utf8"));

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
  illustration: "插画",
  knowledge: "知识图解",
  handdrawn: "手绘",
  sticker: "贴纸",
  magazine: "杂志",
  figurine: "手办",
  photo: "摄影",
  comic: "漫画",
  product: "产品图",
};
const ASPECT_SPEC = { "1:1": "SP-01", "3:4": "SP-02", "9:16": "SP-03", "16:9": "SP-04", "4:3": "SP-04", "4:5": "SP-05", "2:3": "SP-05" };

function gcd(a, b) {
  return b === 0 ? a : gcd(b, a % b);
}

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
    [/对角线|斜向构图|倾斜/, "对角线构图"],
    [/破框|越界|冲出画面/, "主体破框"],
    [/九宫格|9\s*宫格|3×3|3x3/, "九宫格"],
    [/四格|2×2|2x2/, "四格等分"],
    [/三栏|三列|三联/, "三栏并列"],
    [/双栏|两栏|左右对比|对照/, "左右双栏"],
    [/上下|上文下图|看板|条幅/, "上下分区"],
    [/满版|全幅|铺满/, "满版铺满"],
    [/居中|中心构图|对称/, "主体居中"],
    [/留白|极简|大量空白/, "大面积留白"],
    [/网格|拼贴|多图|拼板/, "网格拼贴"],
    [/前景|景深|虚化/, "前景虚化"],
  ];
  for (const [re, label] of rules) if (re.test(text)) return label;
  return "";
}

function inferLightText(text) {
  const rules = [
    [/逆光|背光/, "逆光"],
    [/侧光|侧逆光/, "侧光"],
    [/顶光|俯光/, "顶光"],
    [/柔光|柔和|漫射/, "柔光"],
    [/硬光|直射|强对比/, "硬光"],
    [/低调|暗调|夜景/, "低调暗部"],
    [/高调|明亮|清新/, "高调明亮"],
    [/棚拍|影棚|studio/i, "棚拍布光"],
    [/自然光|日光|阳光|白天/, "自然光"],
    [/夕|黄昏|暖光/, "暖调侧逆光"],
  ];
  for (const [re, label] of rules) if (re.test(text)) return label;
  return "";
}

function inferPaletteText(text) {
  const rules = [
    [/莫兰迪|灰调|低饱和/, "低饱和灰调"],
    [/高饱和|浓郁|鲜艳/, "高饱和"],
    [/黑白|单色|线稿/, "黑白 / 单色"],
    [/马卡龙|粉彩|奶油/, "马卡龙粉彩"],
    [/复古|怀旧|胶片/, "复古胶片"],
    [/赛博|霓虹/, "赛博霓虹"],
    [/大地色|土色|棕/, "大地色"],
    [/渐变/, "渐变"],
  ];
  for (const [re, label] of rules) if (re.test(text)) return label;
  return "";
}

/** 图片统计 → 光线 / 配色；sharp 缩到 32px 取像素均值与色相分布 */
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
    lums.push(l);
    lum += l;
    sat += mx === 0 ? 0 : (mx - mn) / mx;
    n += 1;
    // 粗色相：先判断主色通道，再按 12 桶归档
    let h = 0;
    if (mx === r) h = ((g - b) / (mx - mn || 1) + 6) % 6;
    else if (mx === g) h = (b - r) / (mx - mn || 1) + 2;
    else h = (r - g) / (mx - mn || 1) + 4;
    hueBins[Math.min(11, Math.max(0, Math.round(h / 6 * 12))) % 12] += mx - mn > 0.08 ? 1 : 0;
  }
  lum /= n;
  sat /= n;
  const mean = lums.reduce((a, b) => a + b, 0) / lums.length;
  for (const l of lums) contrastSq += (l - mean) ** 2;
  const contrast = Math.sqrt(contrastSq / lums.length);

  const light = lum > 0.72 ? "高调明亮" : lum < 0.34 ? "低调暗部" : contrast > 0.26 ? "强对比硬光" : "中间调柔光";

  // 12 桶里暖色区（0-2、10-11）与冷色区（5-9）
  const warm = hueBins.slice(0, 3).reduce((a, b) => a + b, 0) + hueBins.slice(10).reduce((a, b) => a + b, 0);
  const cool = hueBins.slice(5, 10).reduce((a, b) => a + b, 0);
  const colored = warm + cool || 1;
  const palette = sat < 0.1 && contrast < 0.3
    ? "黑白 / 低饱和"
    : sat < 0.22
      ? (warm / colored > 0.6 ? "暖色 · 低饱和" : cool / colored > 0.6 ? "冷色 · 低饱和" : "中性灰调")
      : (warm / colored > 0.6 ? "暖色 · 高饱和" : cool / colored > 0.6 ? "冷色 · 高饱和" : "冷暖对比");
  return { light, palette, stats: { lum: Number(lum.toFixed(3)), sat: Number(sat.toFixed(3)), contrast: Number(contrast.toFixed(3)) } };
}

const sourceById = new Map(CASES.sources.map((s) => [s.id, s]));

const converted = CASES.items.filter((item) => (item.prompt ?? "").trim().length > 0);
const skipped = CASES.items.filter((item) => !(item.prompt ?? "").trim());

const items = [];
for (const item of converted) {
  const prompt = item.prompt.replace(/\r/g, "").trim();
  const fallback = CASE_DEFAULTS[item.category] ?? { actionId: "A-001", specId: "SP-01" };
  const { aspect, specId } = aspectOf(item.w, item.h);
  const categoryTitle = CASE_CATEGORY_TITLE[item.category] ?? item.category;
  const src = sourceById.get(item.source) ?? {};
  const sourceName = src.name ?? item.source ?? "";

  const structureText = inferStructure(prompt);
  const lightText = inferLightText(prompt);
  const paletteText = inferPaletteText(prompt);

  let mood = null;
  if (!noImages) {
    try {
      mood = await imageMood(join(repoRoot, "references", item.file));
    } catch (err) {
      console.warn(`读图失败 ${item.file}：${err.message}`);
    }
  }

  const light = lightText || mood?.light || "按原图光线";
  const palette = paletteText || mood?.palette || "按原图配色";

  items.push({
    code: `CS-${String(CASES.items.indexOf(item) + 1).padStart(4, "0")}`,
    title: item.title,
    desc: `${categoryTitle}案例 · ${sourceName}${item.author ? ` / ${item.author}` : ""}，正文为上游原文，可直接当模板复用。`,
    structure: structureText || "按原图构图",
    light,
    palette,
    aspect,
    specId: specId || fallback.specId,
    actionId: fallback.actionId,
    template: prompt,
    keywords: [...new Set([categoryTitle, structureText, palette, sourceName].filter(Boolean))].slice(0, 5),
    caseCategory: item.category,
    image: item.file,
    sourceName,
    author: item.author ?? "",
    sourceUrl: item.sourceUrl ?? "",
    derived: {
      structure: structureText ? "text" : "default",
      light: lightText ? "text" : mood ? "image" : "default",
      palette: paletteText ? "text" : mood ? "image" : "default",
    },
    mood,
  });
}

const tally = (key) => ({
  text: items.filter((i) => i.derived[key] === "text").length,
  image: items.filter((i) => i.derived[key] === "image").length,
  default: items.filter((i) => i.derived[key] === "default").length,
});

const doc = {
  kind: "case-derived",
  category: "case",
  title: "案例模板",
  prefix: "CS",
  derived: true,
  note: "template 字段是上游原文；structure 由文字推断，light/palette 优先文字、其次读图统计；都标了 derived 来源。",
  source: CASES.sources.map((s) => s.name).filter(Boolean),
  generatedAt: new Date().toISOString(),
  count: items.length,
  skipped: skipped.map((item) => ({ code: `CS-${String(CASES.items.indexOf(item) + 1).padStart(4, "0")}`, reason: "上游没有 prompt" })),
  inference: { structure: tally("structure"), light: tally("light"), palette: tally("palette") },
  items,
};

if (!checkOnly) {
  writeFileSync(join(repoRoot, "references", "templates", "10-cases.json"), `${JSON.stringify(doc, null, 2)}\n`, "utf8");
}

console.log(
  JSON.stringify(
    {
      ok: true,
      written: checkOnly ? "（--check 未写盘）" : "references/templates/10-cases.json",
      converted: items.length,
      skipped: skipped.length,
      aspect: Object.fromEntries([...new Set(items.map((i) => i.aspect))].sort().map((a) => [a, items.filter((i) => i.aspect === a).length])),
      specUnmapped: items.filter((i) => !i.specId).length,
      inference: doc.inference,
    },
    null,
    2,
  ),
);
