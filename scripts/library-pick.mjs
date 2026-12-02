#!/usr/bin/env node
/**
 * 图库只读挑选入口（装进 skill 包后放到 bin/pick.mjs）。
 *
 * 为什么要有它：图库有 2000 多条资产，Agent 为了「挑模板」去读 references/index.md（25 KB）
 * 或 library-template.json（1 MB）既慢又容易淹掉上下文。这里只做本地过滤 + 排序，
 * 直接吐出 5 条带序号的候选菜单，Agent 转述给用户选就行。
 *
 * 用法：
 *   node bin/pick.mjs --kind template --q "秋天 海报" --limit 5
 *   node bin/pick.mjs --kind layout --q "社媒卡" --aspect 3:4
 *   node bin/pick.mjs --q "复古 胶片" --json
 *
 * 不联网、不写盘、不发请求。
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const KIND_LABEL = { layout: "版式", template: "模板" };
const SOURCES = [
  { kind: "layout", file: "references/library-layout.json" },
  { kind: "template", file: "references/library-template.json" },
];

/** 用户口语 → 库里的实际关键词。库里是策展标签（摄影 / 贴纸 / 产品图），用户说的是「写真 / 表情包 / 商品」。 */
const SYNONYMS = {
  头像: ["人像", "肖像", "照片"],
  人像: ["摄影", "照片", "肖像"],
  写真: ["摄影", "照片"],
  自拍: ["照片", "摄影"],
  老照片: ["复古", "照片"],
  表情包: ["贴纸", "表情"],
  贴纸: ["表情"],
  封面: ["社媒卡", "海报", "主视觉"],
  小红书: ["社媒卡"],
  公众号: ["海报", "信息图"],
  商品: ["产品图", "产品"],
  电商: ["产品图", "社媒卡"],
  手办: ["3D 手办"],
  科普: ["知识图解"],
  教程: ["知识图解", "信息图"],
  流程: ["信息图"],
  对比: ["信息图", "对照"],
  漫画: ["漫画", "分镜"],
  分镜: ["漫画"],
  海报: ["杂志海报", "主视觉"],
  电影感: ["摄影", "复古胶片"],
};

/** 比例词不参与关键词匹配，直接当画幅偏好 */
const ASPECT_WORDS = {
  竖版: ["3:4", "9:16"],
  竖屏: ["9:16", "3:4"],
  方图: ["1:1"],
  方形: ["1:1"],
  正方形: ["1:1"],
  横版: ["16:9"],
  横屏: ["16:9"],
};

function parseArgs(argv) {
  const out = { kind: "all", q: "", aspect: "", limit: 5, json: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--json") out.json = true;
    else if (arg === "--kind") out.kind = (argv[++i] ?? "all").toLowerCase();
    else if (arg === "--q") out.q = (argv[++i] ?? "").trim();
    else if (arg === "--aspect") out.aspect = (argv[++i] ?? "").trim();
    else if (arg === "--limit") out.limit = Math.max(1, Number(argv[++i] ?? 5) || 5);
    else if (arg === "--help" || arg === "-h") out.help = true;
  }
  return out;
}

function loadItems(kindFilter) {
  const items = [];
  for (const source of SOURCES) {
    if (kindFilter !== "all" && kindFilter !== source.kind) continue;
    const path = join(root, source.file);
    if (!existsSync(path)) continue;
    const doc = JSON.parse(readFileSync(path, "utf8"));
    const list = Array.isArray(doc) ? doc : doc.items ?? doc.entries ?? [];
    for (const it of list) items.push({ ...it, kind: source.kind });
  }
  return items;
}

/** 用户常整句丢过来（「帮我做个自拍头像」），除了按分隔符切，还要从长句里认出已知说法 */
function tokens(text) {
  const pieces = String(text ?? "")
    .toLowerCase()
    .split(/[\s,，、/·|。！？!?]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const out = new Set();
  for (const piece of pieces) {
    out.add(piece);
    if (piece.length > 2) {
      for (const key of [...Object.keys(SYNONYMS), ...Object.keys(ASPECT_WORDS)]) {
        if (piece.includes(key)) out.add(key);
      }
    }
    // 中文长句没有空格，切不出「奶茶」「头像」这类实体：用 2～4 字滑窗兜底召回
    if (piece.length >= 5 && /^[\u4e00-\u9fa5]+$/.test(piece)) {
      for (let start = 0; start < piece.length - 1; start++) {
        for (let size = 2; size <= 4 && start + size <= piece.length; size++) {
          out.add(piece.slice(start, start + size));
        }
      }
    }
  }
  return [...out];
}

/** 每个原始词带一组同义词，同义词只算半票，避免把结果带偏 */
function weightedTokens(qTokens) {
  const out = [];
  for (const token of qTokens) {
    out.push({ t: token, w: 1 });
    for (const alt of SYNONYMS[token] ?? []) out.push({ t: alt.toLowerCase(), w: 0.55 });
  }
  return out;
}

function score(item, qWeighted, aspects) {
  let total = 0;
  if (aspects.length && aspects.includes(item.aspect)) total += 45;
  if (!qWeighted.length) return total;
  const code = String(item.code ?? "").toLowerCase();
  const title = String(item.title ?? "").toLowerCase();
  const keys = (item.keywords ?? []).join(" ").toLowerCase();
  const desc = String(item.desc ?? "").toLowerCase();
  const cat = String(item.categoryTitle ?? "").toLowerCase();
  for (const { t, w } of qWeighted) {
    let hit = 0;
    if (code.includes(t)) hit = 60;
    else if (title.includes(t)) hit = 30;
    else if (keys.includes(t)) hit = 18;
    else if (cat.includes(t)) hit = 14;
    else if (desc.includes(t)) hit = 6;
    total += hit * w;
  }
  return total;
}

function oneLine(item) {
  const parts = [];
  if (item.categoryTitle) parts.push(item.categoryTitle);
  const keys = (item.keywords ?? [])
    .filter((k) => /^[\u4e00-\u9fa5]/.test(k) && k.length <= 10)
    .slice(0, 3);
  if (keys.length) parts.push(keys.join(" / "));
  if (item.aspect) parts.push(item.aspect);
  if (!parts.length) {
    const text = String(item.desc ?? "").replace(/\s+/g, " ").trim();
    return text ? (text.length > 60 ? `${text.slice(0, 60)}…` : text) : "—";
  }
  return parts.join(" · ");
}

function menuText(hits, args, items, aspectFallback) {
  const prefix = aspectFallback
    ? `（这个库没有 ${args.aspect || "指定画幅"}的条目，下面是不限画幅的候选）\n`
    : "";
  if (!hits.length) {
    const cats = [...new Set(items.map((i) => i.categoryTitle).filter(Boolean))];
    const aspects = [...new Set(items.map((i) => i.aspect).filter(Boolean))];
    return (
      prefix +
      [
        `没找到匹配的${args.kind === "all" ? "条目" : KIND_LABEL[args.kind] ?? "条目"}。`,
        cats.length ? `这个库现有的分类：${cats.join(" / ")}` : "",
        aspects.length ? `已有画幅：${aspects.join(" ")}` : "",
        "换成上面这些词再试，比如「摄影 人像」「贴纸 表情」；或去掉 --aspect / --kind 限制。",
      ]
        .filter(Boolean)
        .join("\n")
    );
  }
  const lines = hits.map((item, index) => {
    const combo = [item.actionId, item.specId].filter(Boolean).join(" ");
    const head = `${index + 1}. ${item.code} ${item.title} · ${KIND_LABEL[item.kind]}`;
    const tail = `   → ${combo || "-"} · ${item.promptFile ?? "-"}`;
    return `${head}\n   ${oneLine(item)}\n${tail}`;
  });
  return (
    prefix +
    [
      ...lines,
      "",
      `回「1 / 2 / ${hits.length}」就按对应条目编译；也可以直接说「第 2 个换成竖版」。`,
    ].join("\n")
  );
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(`图库挑选（只读）

  node bin/pick.mjs [--kind layout|template|all] [--q <关键词>] [--aspect 3:4|9:16|1:1|4:5|16:9] [--limit 5] [--json]

关键词支持口语同义词（头像→人像、表情包→贴纸、商品→产品图）与画幅词（竖版 / 方图 / 横版）。
输出带序号的候选菜单；--json 给机读结果（含 promptFile 与缩略图路径）。`);
    return;
  }

  const qTokens = tokens(args.q);
  const coreTokens = qTokens.filter((t) => !ASPECT_WORDS[t]);
  const aspects = args.aspect
    ? [args.aspect]
    : [...new Set(qTokens.flatMap((t) => ASPECT_WORDS[t] ?? []))];
  const weighted = weightedTokens(coreTokens);
  const items = loadItems(args.kind);
  // 画幅是硬条件：说了竖版就不该塞 1:1；一条都没有时才退回不限画幅，并在菜单里讲清楚
  let pool = aspects.length ? items.filter((item) => aspects.includes(item.aspect)) : items;
  const aspectFallback = aspects.length > 0 && pool.length === 0;
  if (aspectFallback) pool = items;
  const hits = pool
    .map((item) => ({ item, s: score(item, weighted, aspects) }))
    .filter(({ s }) => (coreTokens.length || aspects.length ? s > 0 : true))
    .sort((a, b) => b.s - a.s || String(a.item.code).localeCompare(String(b.item.code)))
    .slice(0, args.limit)
    .map(({ item }) => item);

  if (args.json) {
    console.log(
      JSON.stringify(
        {
          query: args.q,
          kind: args.kind,
          aspect: args.aspect || aspects[0] || null,
          aspectFallback,
          count: hits.length,
          hits: hits.map((item) => ({
            code: item.code,
            kind: item.kind,
            title: item.title,
            category: item.categoryTitle ?? null,
            aspect: item.aspect ?? null,
            actionId: item.actionId ?? null,
            specId: item.specId ?? null,
            summary: oneLine(item),
            promptFile: item.promptFile ?? null,
            asset: item.asset ?? null,
            source: item.source ?? null,
          })),
        },
        null,
        2,
      ),
    );
    return;
  }

  console.log(menuText(hits, args, items, aspectFallback));
}

main();
