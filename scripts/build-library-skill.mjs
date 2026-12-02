#!/usr/bin/env node
/**
 * 生成「图库 Skill」：把项目里 2040 条视觉资产（170 版式 + 191 模板 + 1679 案例）
 * 按 handraw-style 的包规格打包成一个可安装的 skill 目录。
 *
 * 包结构（对齐 handraw-style 的约定）：
 *   SKILL.md                 契约：编号规则、三种模式、怎么调用、禁止行为
 *   references/library.json  2040 条统一条目（含 actionId / specId / prompt / 版权）
 *   references/index-*.md    三份人读索引（版式 / 模板 / 案例）
 *   gallery/index.html       单文件画廊（数据内联，file:// 可直接打开）
 *   assets/                  缩略图与版式图（保持上游来源目录）
 *   bin/compose.mjs          只读编排入口，复用 dist/.skill-bundle 的产物
 *
 * 用法：node scripts/build-library-skill.mjs [--out dist/skill-library]
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");
const outArg = process.argv.indexOf("--out");
const outDir = outArg > -1 ? resolve(process.argv[outArg + 1]) : join(repoRoot, "dist", "skill-library");

const CASE_CATEGORY_TITLE = {
  illustration: "插画",
  knowledge: "知识图解",
  handdrawn: "手绘",
  sticker: "表情",
  magazine: "杂志海报",
  figurine: "3D 手办",
  photo: "照片",
  comic: "漫画",
  product: "产品",
};

/** 案例没有 actionId/specId：按分类给默认映射，保证「编号 → 合法组合」这条路能走通 */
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

const version = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")).version ?? "0.0.0";

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function requireFile(path, hint) {
  if (!existsSync(path)) {
    console.error(`缺少 ${path}${hint ? `（${hint}）` : ""}`);
    process.exit(1);
  }
}

/** 上游描述里混着 <br> 与 HTML 实体，落盘前统一成纯文本 */
function plain(text) {
  if (!text) return "";
  return String(text)
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n")
    .trim();
}

function loadLayouts() {
  const manifest = readJson(join(repoRoot, "references", "manifest.json"));
  // 官方排版提示词（scripts/sync-handraw-layouts.mjs 产出）；没有就退回「标题 + 描述」起稿
  const promptsPath = join(repoRoot, "references", "layouts-prompts.json");
  const official = existsSync(promptsPath)
    ? new Map(readJson(promptsPath).entries.map((e) => [e.code, e]))
    : new Map();

  return manifest.types.map((t) => {
    const off = official.get(t.code);
    return {
      kind: "layout",
      code: t.code,
      category: t.category,
      categoryTitle: (manifest.categories.find((c) => c.id === t.category) ?? {}).title ?? t.category,
      title: t.title,
      desc: plain(t.desc),
      aspect: t.aspect,
      specId: t.specId,
      actionId: t.actionId,
      prompt: off?.prompt ?? "",
      promptSource: off ? "official" : "derived",
      keywords: t.keywords ?? [],
      source: manifest.source?.name ?? "handraw-style",
      licence: manifest.source?.licence ?? "保留作者 yang0 与原仓库地址",
      asset: `assets/layouts/${t.file}`,
      srcFile: join(repoRoot, "references", "cases", "handraw", "types", t.file),
    };
  });
}

function loadTemplates() {
  const dir = join(repoRoot, "references", "templates");
  const out = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const doc = readJson(join(dir, file));
    if (!Array.isArray(doc.items)) continue;
    const derivedFromCases = doc.kind === "case-derived" || doc.kind === "sample-derived";
    const fromSample = doc.kind === "sample-derived";
    for (const item of doc.items) {
      out.push({
        kind: "template",
        code: item.code,
        category: doc.category,
        categoryTitle: derivedFromCases ? `${CASE_CATEGORY_TITLE[item.caseCategory] ?? item.caseCategory}模板` : doc.title,
        title: item.title,
        desc: plain(item.desc),
        structure: item.structure ?? "",
        light: item.light ?? "",
        palette: item.palette ?? "",
        aspect: item.aspect ?? "",
        specId: item.specId ?? "",
        actionId: item.actionId ?? "",
        prompt: item.template ?? "",
        promptSource: fromSample ? "annotated" : "official",
        derivedFields: item.derived,
        keywords: item.keywords ?? [],
        source: derivedFromCases ? item.sourceName : (doc.source ?? []).join(" / "),
        licence: fromSample
          ? "图片版权归上游作者（署名见条目）；提示词正文为看图标注，非上游原文"
          : derivedFromCases
            ? "上游作品原文，署名见 entries 内作者与来源链接"
            : "改编自公开 prompt 合集（MIT / Apache-2.0 / CC BY 4.0 / CC0），署名随分类保留",
        asset: derivedFromCases
          ? `assets/cases/${String(item.image ?? "").replace(/^cases\//, "")}`
          : (() => {
              const previewAbs = join(repoRoot, "references", "templates", "preview", `${item.code}.webp`);
              return existsSync(previewAbs) ? `assets/templates/${item.code}.webp` : "";
            })(),
        srcFile: derivedFromCases
          ? join(repoRoot, "references", item.image)
          : (() => {
              const previewAbs = join(repoRoot, "references", "templates", "preview", `${item.code}.webp`);
              return existsSync(previewAbs) ? previewAbs : "";
            })(),
        fromCase: derivedFromCases,
        fromSample,
      });
    }
  }
  return out;
}

function loadCases() {
  const index = readJson(join(repoRoot, "references", "cases", "index.json"));
  // 已转成模板条目的案例不再重复收录：
  //   10-cases.json（上游自带 prompt 的 1117 条）+ 11-samples.json（看图标注正文的 562 条）
  const converted = new Set();
  for (const file of ["10-cases.json", "11-samples.json"]) {
    const path = join(repoRoot, "references", "templates", file);
    if (existsSync(path)) for (const item of readJson(path).items) converted.add(item.code);
  }
  return index.items.map((item, i) => {
    const fallback = CASE_DEFAULTS[item.category] ?? { actionId: "A-001", specId: "SP-01" };
    return {
      kind: "case",
      code: `CS-${String(i + 1).padStart(4, "0")}`,
      category: item.category,
      categoryTitle: CASE_CATEGORY_TITLE[item.category] ?? item.category,
      title: item.title,
      desc: "上游没有 prompt，仅作样张参考；需要正文请挑同分类模板。",
      aspect: "",
      specId: fallback.specId,
      actionId: fallback.actionId,
      prompt: "",
      keywords: [CASE_CATEGORY_TITLE[item.category] ?? item.category],
      source: item.author ? `${index.sources.find((s) => s.id === item.source)?.name ?? item.source} / ${item.author}` : (item.source ?? ""),
      licence: index.sources.find((s) => s.id === item.source)?.licence ?? "",
      sourceUrl: item.sourceUrl ?? "",
      asset: `assets/cases/${item.file.replace(/^cases\//, "")}`,
      srcFile: join(repoRoot, "references", item.file),
    };
  }).filter((entry) => !converted.has(entry.code));
}

function assertUnique(entries) {
  const seen = new Map();
  for (const e of entries) {
    if (seen.has(e.code)) {
      console.error(`编号重复：${e.code}（${seen.get(e.code)} / ${e.kind}）`);
      process.exit(1);
    }
    seen.set(e.code, e.kind);
  }
}

function table(headers, rows) {
  return `| ${headers.join(" | ")} |\n| ${headers.map(() => "---").join(" | ")} |\n${rows.map((r) => `| ${r.join(" | ")} |`).join("\n")}\n`;
}

function writeReadme(entries) {
  const layouts = entries.filter((e) => e.kind === "layout");
  const templates = entries.filter((e) => e.kind === "template");
  const promptTemplates = templates.filter((e) => !e.fromCase);
  const caseTemplates = templates.filter((e) => e.fromCase);
  const cases = entries.filter((e) => e.kind === "case");

  const layoutRows = layouts.map((e) => [e.code, e.categoryTitle, e.title, e.aspect, `${e.actionId} + ${e.specId}`]);
  const templateRows = promptTemplates.map((e) => [e.code, e.categoryTitle, e.title, `${e.actionId} + ${e.specId}`, e.aspect || "-"]);

  // 1117 条案例模板逐条列会把索引撑到上百 KB，这里只按分类汇总；逐条明细在 library-template.json
  const caseTemplateByCat = new Map();
  for (const t of caseTemplates) caseTemplateByCat.set(t.categoryTitle, (caseTemplateByCat.get(t.categoryTitle) ?? 0) + 1);
  const caseTemplateRows = [...caseTemplateByCat.entries()].map(([title, count]) => [title, String(count), caseTemplates.find((t) => t.categoryTitle === title)?.actionId + " + " + caseTemplates.find((t) => t.categoryTitle === title)?.specId]);

  const caseByCat = new Map();
  for (const c of cases) caseByCat.set(c.categoryTitle, (caseByCat.get(c.categoryTitle) ?? 0) + 1);
  const caseRows = [...caseByCat.entries()].map(([title, count]) => [title, String(count), cases.find((c) => c.categoryTitle === title)?.actionId + " + " + cases.find((c) => c.categoryTitle === title)?.specId]);

  return [
    `# 索引 · 版式（${layouts.length}）\n`,
    table(["编号", "分类", "名称", "比例", "建议组合"], layoutRows),
    `\n# 索引 · 模板（${promptTemplates.length}）\n`,
    table(["编号", "分类", "名称", "建议组合", "比例"], templateRows),
    `\n# 索引 · 案例模板（${caseTemplates.length}，CS-xxxx 逐条见 library-template.json）\n`,
    table(["分类", "数量", "默认组合"], caseTemplateRows),
    `\n# 索引 · 案例样张（${cases.length}，上游无 prompt，只能看图）\n`,
    table(["分类", "数量", "默认组合"], caseRows),
  ].join("\n");
}

function entryPrompt(e) {
  if (e.prompt) return e.prompt;
  // 版式与部分模板没有正文：用标题 + 描述 + 结构提示拼一个可执行的起点
  return [e.title, e.desc, e.structure ? `构图：${e.structure}` : "", e.light ? `光线：${e.light}` : "", e.palette ? `配色：${e.palette}` : ""]
    .filter(Boolean)
    .join("；");
}

function buildGalleryData(entries) {
  const kinds = [
    { id: "layout", title: "版式", count: entries.filter((e) => e.kind === "layout").length },
    { id: "template", title: "模板", count: entries.filter((e) => e.kind === "template").length },
    { id: "case", title: "案例", count: entries.filter((e) => e.kind === "case").length },
  ];
  const cats = [...new Set(entries.map((e) => `${e.kind}:${e.categoryTitle}`))];

  return {
    v: version,
    kinds,
    cats,
    items: entries.map((e) => ({
      c: e.code,
      k: e.kind,
      g: e.categoryTitle,
      t: e.title,
      d: e.desc,
      p: e.prompt,
      a: e.actionId,
      s: e.specId,
      r: e.aspect,
      i: e.asset,
      o: e.source,
      l: e.licence,
    })),
  };
}

function galleryHtml(data) {
  const payload = JSON.stringify(data).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MediaForge 图库 · ${data.items.length} 条</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 26px 22px 60px; font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; background: #faf9f6; color: #22201d; }
  h1 { font-size: 20px; margin: 0 0 4px; letter-spacing: .02em; }
  .sub { color: #7a756c; font-size: 13px; margin-bottom: 18px; }
  .bar { position: sticky; top: 0; z-index: 2; background: #faf9f6; padding: 10px 0 12px; border-bottom: 1px solid #ebe6dd; margin-bottom: 16px; }
  .bar input { width: 100%; padding: 10px 13px; border: 1px solid #ddd6ca; border-radius: 9px; font-size: 14px; background: #fff; outline: none; }
  .bar input:focus { border-color: #b4552d; }
  .chips { display: flex; gap: 7px; flex-wrap: wrap; margin-top: 9px; }
  .chip { padding: 6px 12px; border: 1px solid #ddd6ca; border-radius: 999px; background: #fff; font-size: 12.5px; cursor: pointer; color: #5d584f; }
  .chip.on { background: #b4552d; border-color: #b4552d; color: #fff; }
  .count { font-size: 12px; color: #8c867b; margin: 4px 0 12px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(196px, 1fr)); gap: 12px; }
  .card { border: 1px solid #e8e2d7; border-radius: 12px; background: #fff; overflow: hidden; cursor: pointer; transition: border-color .15s, transform .15s; }
  .card:hover { border-color: #c58a6d; transform: translateY(-1px); }
  .thumb { width: 100%; aspect-ratio: 4/3; object-fit: cover; background: #f3efe7; display: block; }
  .noimg { width: 100%; aspect-ratio: 4/3; display: flex; align-items: center; justify-content: center; background: #f3efe7; color: #a59e92; font-size: 12px; }
  .body { padding: 9px 11px 11px; }
  .code { font: 11px ui-monospace, Menlo, monospace; color: #b4552d; letter-spacing: .04em; }
  .title { font-size: 13.5px; font-weight: 600; margin: 3px 0 2px; line-height: 1.35; }
  .meta { font-size: 11.5px; color: #8c867b; }
  .empty { color: #8c867b; font-size: 13px; padding: 40px 0; text-align: center; }
  .panel { position: fixed; inset: 0; background: rgba(30,26,22,.42); display: none; align-items: center; justify-content: center; padding: 24px; z-index: 10; }
  .panel.on { display: flex; }
  .sheet { background: #fff; border-radius: 14px; max-width: 760px; width: 100%; max-height: 86vh; overflow: auto; }
  .sheet .pic { width: 100%; max-height: 46vh; object-fit: contain; background: #f3efe7; }
  .sheet .inner { padding: 16px 18px 22px; }
  .sheet h2 { margin: 0 0 4px; font-size: 17px; }
  .sheet .k { font: 12px ui-monospace, monospace; color: #b4552d; }
  .sheet p { font-size: 13px; line-height: 1.65; color: #47433c; margin: 8px 0; }
  .kv { font-size: 12.5px; color: #6b655c; margin: 6px 0; }
  .prompt { margin-top: 12px; background: #faf7f2; border: 1px solid #ece5d9; border-radius: 9px; padding: 11px 12px; font-size: 12.5px; line-height: 1.6; color: #38342d; white-space: pre-wrap; word-break: break-word; max-height: 220px; overflow: auto; }
  .acts { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
  .btn { padding: 8px 14px; border: 1px solid #b4552d; border-radius: 8px; background: #b4552d; color: #fff; font-size: 12.5px; cursor: pointer; }
  .btn.ghost { background: #fff; color: #b4552d; }
  .toast { position: fixed; left: 50%; bottom: 26px; transform: translateX(-50%); background: #22201d; color: #fff; padding: 9px 16px; border-radius: 8px; font-size: 12.5px; opacity: 0; transition: opacity .18s; pointer-events: none; }
</style>
</head>
<body>
<h1>MediaForge 图库</h1>
<div class="sub">版式 · 模板 · 案例 三库合一，共 <span id="total"></span> 条。点卡片看详情，复制编号交给 Agent。</div>
<div class="bar">
  <input id="q" placeholder="搜编号 / 标题 / 关键词 / 分类">
  <div class="chips" id="chips"></div>
</div>
<div class="count" id="count"></div>
<div class="grid" id="grid"></div>
<div class="panel" id="panel"><div class="sheet" id="sheet"></div></div>
<div class="toast" id="toast">已复制</div>
<script>
const DATA = ${payload};
const KIND = Object.fromEntries(DATA.kinds.map(k => [k.id, k.title]));
let kind = "all", cat = "all", keyword = "";
const $ = (id) => document.getElementById(id);
document.getElementById("total").textContent = DATA.items.length;

function chips(){
  const el = $("chips");
  const all = {id:"all", title:"全部 " + DATA.items.length};
  const kindChips = [all, ...DATA.kinds.map(k => ({id:"kind:"+k.id, title:k.title+" "+k.count}))];
  const catChips = DATA.cats.filter(c => kind === "all" || c.startsWith(kind+":")).map(c => ({id:"cat:"+c, title:c.split(":")[1]}));
  el.innerHTML = [...kindChips, ...catChips].map(c => {
    const on = c.id === kind || c.id === cat ? " on" : "";
    return '<span class="chip'+on+'" data-id="'+c.id+'">'+esc(c.title)+'</span>';
  }).join("");
  el.querySelectorAll(".chip").forEach(ch => ch.onclick = () => {
    const id = ch.dataset.id;
    if (id === "all") { kind = "all"; cat = "all"; }
    else if (id.startsWith("kind:")) { kind = id.slice(5); cat = "all"; }
    else cat = id;
    render();
  });
}

function esc(s){ return String(s == null ? "" : s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); }

function match(it){
  if (kind !== "all" && it.k !== kind) return false;
  if (cat !== "all" && "cat:" + it.k + ":" + it.g !== cat) return false;
  if (!keyword) return true;
  const hay = [it.c, it.t, it.g, it.d, it.o, (it.p||"").slice(0,120)].join(" ").toLowerCase();
  return keyword.split(/\\s+/).every(w => hay.includes(w));
}

function card(it){
  const img = it.i ? '<img class="thumb" loading="lazy" src="'+esc(it.i)+'" alt="'+esc(it.t)+'">' : '<div class="noimg">无预览图</div>';
  return '<div class="card" data-c="'+esc(it.c)+'">'+img+'<div class="body"><div class="code">'+esc(it.c)+
    '</div><div class="title">'+esc(it.t)+'</div><div class="meta">'+esc(KIND[it.k]||it.k)+' · '+esc(it.g)+'</div></div></div>';
}

let shown = [];
function render(){
  chips();
  shown = DATA.items.filter(match);
  $("count").textContent = "命中 " + shown.length + " / " + DATA.items.length;
  const grid = $("grid");
  const first = shown.slice(0, 240);
  grid.innerHTML = first.length ? first.map(card).join("") : '<div class="empty">没有匹配的条目</div>';
  grid.querySelectorAll(".card").forEach(el => el.onclick = () => open(el.dataset.c));
  if (shown.length > first.length) {
    grid.insertAdjacentHTML("beforeend", '<div class="empty">只渲染前 240 条，用搜索或分类缩小范围（共 '+shown.length+' 条）</div>');
  }
}

function open(code){
  const it = DATA.items.find(x => x.c === code);
  if (!it) return;
  const img = it.i ? '<img class="pic" src="'+esc(it.i)+'" alt="'+esc(it.t)+'">' : '';
  const prompt = it.p ? '<div class="prompt">'+esc(it.p)+'</div>' : '<div class="kv">本条没有正文，按标题与描述起稿。</div>';
  $("sheet").innerHTML = img + '<div class="inner"><div class="k">'+esc(it.c)+' · '+esc(KIND[it.k])+' · '+esc(it.g)+'</div><h2>'+esc(it.t)+'</h2>'+
    (it.d ? '<p>'+esc(it.d)+'</p>' : '') +
    '<div class="kv">建议组合：'+esc(it.a)+' + '+(it.s ? esc(it.s) : "-")+(it.r ? ' · 比例 '+esc(it.r) : '')+'</div>'+
    (it.o ? '<div class="kv">来源：'+esc(it.o)+'</div>' : '')+
    (it.l ? '<div class="kv">许可：'+esc(it.l)+'</div>' : '')+
    prompt +
    '<div class="acts"><span class="btn" id="cp">复制编号</span><span class="btn ghost" id="cpc">复制 build 命令</span></div></div>';
  $("panel").classList.add("on");
  $("cp").onclick = () => copy(it.c);
  $("cpc").onclick = () => copy('node "<本 skill 目录>/bin/compose.mjs" build "'+it.a+' '+(it.s||'')+' | '+String(it.p||it.t).replace(/"/g,"'").slice(0,120)+'"');
}

function copy(text){ navigator.clipboard?.writeText(text).then(()=>{ const t=$("toast"); t.style.opacity=1; setTimeout(()=>t.style.opacity=0,900); }); }

$("q").oninput = (e) => { keyword = e.target.value.trim().toLowerCase(); render(); };
$("panel").onclick = (e) => { if (e.target.id === "panel") $("panel").classList.remove("on"); };
document.addEventListener("keydown", e => { if (e.key === "Escape") $("panel").classList.remove("on"); });
render();
</script>
</body>
</html>
`;
}

function skillMd(entries) {
  const layouts = entries.filter((e) => e.kind === "layout");
  const templates = entries.filter((e) => e.kind === "template");
  const caseTemplates = templates.filter((e) => e.fromCase);
  const sampleTemplates = templates.filter((e) => e.fromSample);

  return `---
name: mediaforge-library
display_name: MediaForge 图库
display_name_en: MediaForge Visual Library
description: 用户要找图库素材、参考图、海报案例、版式灵感或提示词模板时使用。内置 ${entries.length} 条视觉资产（${layouts.length} 版式 + ${templates.length} 提示词模板），按编号取详情、经只读入口校验后编译成模型请求体；不自己写提示词。
description_zh: 用户要找图库素材、参考图、海报案例、版式灵感或提示词模板时使用。内置 ${entries.length} 条视觉资产（${layouts.length} 版式 + ${templates.length} 提示词模板），按编号取详情、经只读入口校验后编译成模型请求体；不自己写提示词。
description_en: Use when the user wants visual references, poster cases, layout ideas or reusable prompt templates. ${entries.length} indexed assets (${layouts.length} layouts, ${templates.length} prompt templates). Pick an ID, validate and compile it with the bundled read-only entry instead of free-writing prompts.
version: ${version}
author: mediaforge
examples_zh:
  - "找几个秋天奶茶海报的模板，列出来让我挑"
  - "有没有适合小红书的社媒卡版式"
  - "SC-001 上文下图社媒卡，主题：秋天第一杯奶茶"
  - "CS-0420 这个案例的构图，换成 3:4 竖版"
examples_en:
  - "Find a reference poster for autumn"
  - "PH-001 old photo restoration, reference is my mom's 1993 photo"
  - "SC-001 image-top text-bottom social card, theme: first milk tea of autumn"
---

# MediaForge 图库（版式 / 模板）

**共 ${entries.length} 条**，每条一个稳定编号。你的职责是「选号 → 调入口 → 交付 payload」，
不是自由发挥写提示词。

## 编号规则

| 前缀 | 类型 | 数量 | 是什么 |
|---|---|---|---|
| \`SC\` \`IG\` \`SB\` \`IP\` \`EC\` | 版式 | ${layouts.length} | 构图与图文结构（社媒卡 / 信息图 / 漫画分镜 / IP / 电商） |
| \`PH\` 等 9 个前缀 | 公开模板 | ${templates.length - caseTemplates.length} | 成段提示词正文 + 构图/光线/配色说明 |
| \`CS-\` | 案例转模板 | ${caseTemplates.length - sampleTemplates.length} | 上游作品自带 prompt，转成模板条目：有正文、有结构/光线/配色、有缩略图 |
| \`CS-\` | 样张转模板 | ${sampleTemplates.length} | 上游没写 prompt，看图标注成可复用正文（非上游原文）：有正文、有结构/光线/配色、有缩略图 |

四类加起来正好 ${entries.length} 条，**每一类都有正文、可直接编译**。
样张转模板的正文是看图标注整理（非作者原文），交付时仍要保留上游署名与许可。

编号是稳定寻址：同一个编号永远指同一条资产，不要猜、不要近似替换。

## 三种模式

**模式一 · 指定编号**：用户给编号（如 \`PH-001\`），只读 \`entries/PH-001.md\` 这一个文件，拿正文与建议组合。
**模式二 · 描述推荐**：用户只给需求，先读 \`references/index.md\`（分类索引表）挑 2–3 条候选，再让用户定编号。
**模式三 · 案例借鉴**：用户说「照这个案例的感觉」，读对应 \`entries/CS-xxxx.md\`，取正文与建议组合；需要换画幅就改 \`specId\`，仍走入口校验。

## 挑模板：先给菜单，别让用户报编号

用户说「有没有秋天海报的模板」「找个社媒卡的版式」这类需求时：

- **不要**让他自己去翻 \`gallery/index.html\` 或 \`references/index.md\`；
- **不要**反问「你要 PH-001 还是 CS-0420」——用户不认识编号；
- 跑一次挑选入口，它只读包内索引、不联网，直接给出带序号的候选菜单。

\`\`\`bash
node "<本 skill 目录>/bin/pick.mjs" --kind template --q "秋天 海报" --limit 5
node "<本 skill 目录>/bin/pick.mjs" --kind layout --q "社媒卡" --aspect 3:4 --limit 5
node "<本 skill 目录>/bin/pick.mjs" --q "复古 胶片" --json
\`\`\`

人读输出长这样，可以直接转述：

\`\`\`text
1. SC-001 上文下图社媒卡 · 版式 · 3:4
   小红书社媒卡，上文下图结构：上方主题文字，下方主图
   → A-001 SP-02 · entries/SC-001.md

回「1 / 2 / 3」就按对应条目编译；也可以直接说「第 2 个换成竖版」。
\`\`\`

规则：

1. 菜单 3～5 条，一候选一行：**编号 + 标题 + 类型/比例 + 一句用处**，别把参数堆给用户。
2. 用户回数字，直接读 \`entries/<编号>.md\` 取正文与建议组合，走 \`build\` 编译，不再确认编号。
3. 用户说「像第 2 个，但换成竖版」——沿用第 2 条的正文与 \`actionId\`，把 \`specId\` 换成竖版规格，仍走入口校验。
4. 两轮内没定下来，直接取第 1 条做，并说明「先按这个来，不合适我再换」。

交付之后补一句可复制的下一步：

- 「换成 3:4 竖版再来一张」
- 「保持这个构图，主题换成 ××」
- 「照着第 2 个的感觉，再来三版」

> **不要整份读 \`references/library.json\`**（只是清单）。需要批量筛选时读
> \`references/library-layout.json\` / \`-template.json\` / \`-case.json\` 中的一份，
> 单条详情一律读 \`entries/<CODE>.md\`（几 KB）。

## 怎么调用（必须走入口）

1. 从 \`entries/<CODE>.md\` 取三样：\`建议组合\`（actionId + specId）、\`提示词正文\`、所属分类。
2. 拼成组合并校验：

\`\`\`bash
node "<本 skill 目录>/bin/compose.mjs" build "<actionId> <specId> | <提示词正文>"
node "<本 skill 目录>/bin/compose.mjs" build "A-002 SP-02 | 以这张老照片为唯一参考，修复划痕与噪点……" --ref "<参考图>"
\`\`\`

3. \`ok:true\` 才把 \`payload\` 交给用户；\`ok:false\` 把 \`errors\` 原样给出，别改编号硬凑。
4. 需要真出图时，把 payload 交给宿主的生图工具，或接 MCP 的 \`mediaforge_run\`；本包只做编排，不发请求。

**注意**：\`bin/compose.mjs\` 只认 MediaForge 的动作/风格/规格/参数/约束编号，**不认图库编号**。
图库编号先换成 \`actionId + specId\` 再进入口，这是两层编号，别混。

## 图库浏览

\`gallery/index.html\` 是单文件画廊（数据内联，双击即开，不需要服务）：
搜索框按编号/标题/关键词/分类过滤，点卡片看大图、来源、许可和 copy 命令。

## 版权与署名

- 版式与案例预览来自上游开源仓库，**各自许可随条目保留**（\`library.json\` 的 \`licence\` 字段、详情面板都会显示）；
- 模板改编自 8 个公开 prompt 合集（MIT / Apache-2.0 / CC BY 4.0 / CC0），品牌与工作室名已替换成风格描述；
- 交付时要保留署名，不要把别人的作品说成自己生成的。

## 禁止行为

- 不编造编号；不确定就检索候选让用户选。
- 不跳过入口自己拼 positive / negative / params。
- 不把图库编号当成动作编号塞进 \`build\`。
- 不因为案例好看就直接复用其提示词原句当作自己的创作。
- 不声称自己生成了图片；你只产出编排结果。
`;
}

// --- 主流程 ---
requireFile(join(repoRoot, "references", "manifest.json"), "先跑 scripts/build-references.mjs");
requireFile(join(repoRoot, "references", "cases", "index.json"), "案例清单缺失");

const layouts = loadLayouts();
const templates = loadTemplates();
const cases = loadCases();
const entries = [...layouts, ...templates, ...cases];
assertUnique(entries);

const missingAssets = entries.filter((e) => e.srcFile && !existsSync(e.srcFile));
if (missingAssets.length > 0) {
  console.error(`缺图 ${missingAssets.length} 张，例如 ${missingAssets[0].srcFile}`);
  process.exit(1);
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(join(outDir, "references"), { recursive: true });
mkdirSync(join(outDir, "gallery"), { recursive: true });
mkdirSync(join(outDir, "bin"), { recursive: true });
mkdirSync(join(outDir, "assets", "layouts"), { recursive: true });
mkdirSync(join(outDir, "assets", "cases"), { recursive: true });

// 1) 契约
writeFileSync(join(outDir, "SKILL.md"), skillMd(entries), "utf8");

// 2) 结构化清单：索引与正文分家。
//    索引只放寻址与选号所需字段（不藏提示词），正文落到 entries/<CODE>.md，
//    这样 Agent 选一次号只读一个几 KB 的小文件，不会把 1.5 MB 整份读进上下文。
const slim = entries.map((e) => ({
  code: e.code,
  kind: e.kind,
  category: e.category,
  categoryTitle: e.categoryTitle,
  title: e.title,
  desc: (e.desc ?? "").slice(0, 60),
  aspect: e.aspect,
  actionId: e.actionId,
  specId: e.specId,
  keywords: e.keywords,
  source: e.source,
  licence: e.licence,
  asset: e.asset,
  promptFile: `entries/${e.code}.md`,
}));

const byKind = (kind) => slim.filter((e) => e.kind === kind);
// 顶层只放清单与指针，不放 2040 条明细：避免 Agent 一次读进 1 MB 索引
writeFileSync(
  join(outDir, "references", "library.json"),
  `${JSON.stringify(
    {
      version,
      counts: { total: entries.length, layout: layouts.length, template: templates.length, case: cases.length, caseTemplate: templates.filter((e) => e.fromCase).length },
      note: "这是清单，不含条目明细。按类型读 library-<kind>.json 或 references/index.md，单条详情读 entries/<CODE>.md。",
      files: { index: "references/index.md", layout: "library-layout.json", template: "library-template.json", case: "library-case.json", entries: "entries/<CODE>.md" },
      numbering: { layout: "SC / IG / SB / IP / EC", template: "PH 等 9 个前缀 + CS- 案例模板", case: "CS-0001..（无正文样张）" },
    },
    null,
    2,
  )}\n`,
);
for (const [kind, count] of [["layout", layouts.length], ["template", templates.length], ["case", cases.length]]) {
  writeFileSync(
    join(outDir, "references", `library-${kind}.json`),
    `${JSON.stringify({ version, kind, count, entries: byKind(kind).map(({ kind: _k, ...rest }) => rest) })}\n`,
  );
}

// 2.1) 每条一个正文文件，Agent 按编号取用
mkdirSync(join(outDir, "entries"), { recursive: true });
for (const e of entries) {
  const body = entryPrompt(e);
  const lines = [
    `# ${e.code} · ${e.title}`,
    "",
    `- 类型：${e.kind === "layout" ? "版式" : e.kind === "template" ? "模板" : "案例"} / ${e.categoryTitle}`,
    `- 建议组合：${e.actionId}${e.specId ? ` + ${e.specId}` : ""}${e.aspect ? ` · ${e.aspect}` : ""}`,
    e.keywords?.length ? `- 关键词：${e.keywords.join("、")}` : "",
    e.fromSample ? "- 正文：看图标注的可复用提示词（非上游原文）" : e.fromCase ? "- 正文：上游作品原文（案例转模板条目）" : e.promptSource === "official" ? "- 提示词：上游 handraw-style 官方原文" : e.promptSource === "derived" ? "- 提示词：由标题与排版描述生成（非上游原文）" : "",
    e.source ? `- 来源：${e.source}` : "",
    e.licence ? `- 许可：${e.licence}` : "",
    e.desc ? `\n${e.desc}` : "",
    "",
    "## 提示词正文",
    "",
    body || "（本条没有正文，按标题与描述起稿。）",
    "",
    "## 调用",
    "",
    "```bash",
    `node "<本 skill 目录>/bin/compose.mjs" build "${e.actionId}${e.specId ? " " + e.specId : ""} | ${body.replace(/"/g, "'").slice(0, 160)}"`,
    "```",
  ].join("\n");
  writeFileSync(join(outDir, "entries", `${e.code}.md`), `${lines.replace(/\n{3,}/g, "\n\n").trim()}\n`, "utf8");
}

// 3) 人读索引
writeFileSync(join(outDir, "references", "index.md"), writeReadme(entries), "utf8");

// 4) 画廊（给人看的，正文截到 800 字内联，双击即开）
const galleryEntries = entries.map(({ srcFile, ...rest }) => ({ ...rest, prompt: entryPrompt(rest).slice(0, 800) }));
writeFileSync(join(outDir, "gallery", "index.html"), galleryHtml(buildGalleryData(galleryEntries)), "utf8");

// 5) 只读入口（复用已构建的 bundle）
const bundle = join(repoRoot, "dist", ".skill-bundle", "bin", "compose.mjs");
if (existsSync(bundle)) {
  copyFileSync(bundle, join(outDir, "bin", "compose.mjs"));
} else {
  console.warn("没找到 dist/.skill-bundle/bin/compose.mjs，先跑 pnpm build:skill；本次生成的包不含编排入口");
}

// 5.1) 挑选入口：只读包内索引，输出带序号的候选菜单（挑模板用）
const picker = join(repoRoot, "scripts", "library-pick.mjs");
if (existsSync(picker)) {
  copyFileSync(picker, join(outDir, "bin", "pick.mjs"));
} else {
  console.warn("没找到 scripts/library-pick.mjs，本次生成的包不含挑选入口");
}

// 6) 资产
let assets = 0;
for (const e of entries) {
  if (!e.asset || !e.srcFile) continue;
  const dest = join(outDir, e.asset);
  if (!existsSync(dest)) {
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(e.srcFile, dest);
    assets += 1;
  }
}

// 7) 元信息（便于自检与后续增量）
const assetBytes = entries.reduce((sum, e) => (e.srcFile && existsSync(e.srcFile) ? sum + statSync(e.srcFile).size : sum), 0);
const meta = {
  version,
  builtAt: new Date().toISOString(),
  counts: { total: entries.length, layout: layouts.length, template: templates.length, case: cases.length, caseTemplate: templates.filter((e) => e.fromCase).length },
  assets,
  assetMB: Number((assetBytes / 1024 / 1024).toFixed(1)),
  hasBin: existsSync(join(outDir, "bin", "compose.mjs")),
  layoutPrompts: {
    official: layouts.filter((e) => e.promptSource === "official").length,
    derived: layouts.filter((e) => e.promptSource === "derived").length,
  },
  numbering: {
    layout: "SC / IG / SB / IP / EC",
    template: "PH 等 9 个前缀 + CS- 案例模板",
    case: "CS-0001..（无正文样张）",
  },
};
writeFileSync(join(outDir, "meta.json"), `${JSON.stringify(meta, null, 2)}\n`);

console.log(JSON.stringify({ ok: true, outDir, ...meta }, null, 2));

