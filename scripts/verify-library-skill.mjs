#!/usr/bin/env node
/**
 * 图库 Skill 验收：条目数、资产完整性、正文文件、入口联调。
 *
 * 用法：node scripts/verify-library-skill.mjs [--dir dist/skill-library]
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");
const dirFlag = process.argv.indexOf("--dir");
const pkg = dirFlag > -1 ? resolve(process.argv[dirFlag + 1]) : join(repoRoot, "dist", "skill-library");

const results = [];
const check = (name, pass, detail) => results.push({ name, pass, detail });

if (!existsSync(join(pkg, "SKILL.md"))) {
  console.error(`找不到 ${join(pkg, "SKILL.md")}`);
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(join(pkg, "references", "library.json"), "utf8"));
check("清单声明的总数是 2040", manifest.counts.total === 2040, JSON.stringify(manifest.counts));

const kinds = [
  ["layout", manifest.counts.layout],
  ["template", manifest.counts.template],
  ["case", manifest.counts.case],
];
let allEntries = [];
const sheets = {};
for (const [kind, expected] of kinds) {
  const doc = JSON.parse(readFileSync(join(pkg, "references", `library-${kind}.json`), "utf8"));
  sheets[kind] = doc;
  allEntries = allEntries.concat(doc.entries);
  check(`${kind} 条目数 ${expected}`, doc.entries.length === expected, String(doc.entries.length));
}

check("三份分表合计 = 2040", allEntries.length === 2040, String(allEntries.length));

const dup = new Set();
let duplicated = 0;
for (const e of allEntries) {
  if (dup.has(e.code)) duplicated += 1;
  dup.add(e.code);
}
check("编号唯一", duplicated === 0, `duplicates=${duplicated}`);

let missingAsset = 0;
let missingEntryFile = 0;
for (const e of allEntries) {
  if (e.asset && !existsSync(join(pkg, e.asset))) missingAsset += 1;
  if (!existsSync(join(pkg, "entries", `${e.code}.md`))) missingEntryFile += 1;
}
check("图片资产齐全", missingAsset === 0, `missing=${missingAsset}`);
check("正文文件齐全", missingEntryFile === 0, `missing=${missingEntryFile}`);

const ph = allEntries.find((e) => e.code === "PH-001");
const phBody = existsSync(join(pkg, "entries", "PH-001.md")) ? readFileSync(join(pkg, "entries", "PH-001.md"), "utf8") : "";
check("PH-001 有正文", phBody.includes("提示词正文") && phBody.length > 300, `${phBody.length} bytes`);

// 版式：170 条都该是上游官方原文，而不是「标题+描述」拼出来的
const meta = existsSync(join(pkg, "meta.json")) ? JSON.parse(readFileSync(join(pkg, "meta.json"), "utf8")) : {};
check("170 条版式都用官方原文", meta.layoutPrompts?.official === 170, JSON.stringify(meta.layoutPrompts ?? null));
const sc = existsSync(join(pkg, "entries", "SC-001.md")) ? readFileSync(join(pkg, "entries", "SC-001.md"), "utf8") : "";
check("SC-001 正文来自上游", sc.includes("官方原文") && sc.includes("小红书社媒卡。排版采用上文下图结构"), sc ? `${sc.length} bytes` : "缺失");

// 案例转模板：CS 条目要有正文、要有推断字段，且不能与样张编号重叠
const caseTplCount = meta.counts?.caseTemplate ?? 0;
check("案例模板条数 > 1000", caseTplCount > 1000, String(caseTplCount));
const csEntries = (sheets.template?.entries ?? []).filter((e) => /^CS-/.test(e.code));
check("CS 模板都带正文", csEntries.length === caseTplCount, `${csEntries.length}/${caseTplCount}`);
const csBody = existsSync(join(pkg, "entries", "CS-0001.md")) ? readFileSync(join(pkg, "entries", "CS-0001.md"), "utf8") : "";
check("CS-0001 有正文与来源", csBody.includes("提示词正文") && csBody.includes("案例转模板条目") && csBody.length > 200, `${csBody.length} bytes`);

// 样张转模板：562 条原「无正文样张」现在都有看图标注正文，且不再出现在 case 分表
const SAMPLE_COUNT = 562;
const sampleTplPath = join(repoRoot, "references", "templates", "11-samples.json");
const sampleCount = existsSync(sampleTplPath) ? JSON.parse(readFileSync(sampleTplPath, "utf8")).items.length : 0;
check("样张转模板条数 = 562", sampleCount === SAMPLE_COUNT, String(sampleCount));
const annotated = (sheets.template?.entries ?? []).filter((e) => existsSync(join(pkg, "entries", `${e.code}.md`)) &&
  readFileSync(join(pkg, "entries", `${e.code}.md`), "utf8").includes("看图标注"));
check("样张模板都标注为看图标注", annotated.length === SAMPLE_COUNT, `${annotated.length}/${SAMPLE_COUNT}`);
check("无正文样张已清空", (sheets.case?.entries ?? []).length === 0, String((sheets.case?.entries ?? []).length));

const bin = join(pkg, "bin", "compose.mjs");
if (existsSync(bin) && ph) {
  const prompt = phBody.split("## 提示词正文")[1]?.split("## 调用")[0]?.trim().slice(0, 120) ?? ph.title;
  const stdout = execFileSync(process.execPath, [bin, "build", `${ph.actionId} ${ph.specId} | ${prompt}`, "--ref", "https://example.com/old.jpg"], {
    cwd: dirname(pkg),
    encoding: "utf8",
  });
  const payload = JSON.parse(stdout);
  check("PH-001 → 入口能编译出 payload", payload.params?.aspect_ratio === "3:4", `${payload.params?.size}`);
  check("PH-001 走的是图生图动作", payload.meta?.actionId === "A-002", payload.meta?.actionId);
} else {
  check("包内带只读入口", false, "缺 bin/compose.mjs（先跑 pnpm build:skill 再 build:library）");
}

const gallery = join(pkg, "gallery", "index.html");
check("画廊存在且内联了数据", existsSync(gallery) && readFileSync(gallery, "utf8").includes('"items"'), existsSync(gallery) ? `${(statSync(gallery).size / 1024).toFixed(0)} KB` : "缺失");

const failed = results.filter((r) => !r.pass);
for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}  — ${r.detail}`);
console.log(`\n${results.length - failed.length}/${results.length} 通过`);
if (failed.length > 0) process.exitCode = 1;
