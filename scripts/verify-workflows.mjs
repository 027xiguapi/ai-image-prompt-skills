#!/usr/bin/env node
/**
 * 工作流 Skill 包验收：manifest 与产物目录对账，SKILL.md 契约与引用检查。
 *
 * 用法：
 *   node scripts/verify-workflows.mjs                 # 校验 dist/skill-workflows
 *   node scripts/verify-workflows.mjs --dir <目录>     # 校验一份装好的包
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");

const dirFlag = process.argv.indexOf("--dir");
const pkg = dirFlag > -1 ? resolve(process.argv[dirFlag + 1]) : join(repoRoot, "dist", "skill-workflows");

let failed = 0;
let passed = 0;
function check(name, ok, detail = "") {
  if (ok) {
    passed += 1;
    console.log(`PASS  ${name}${detail ? `  — ${detail}` : ""}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${name}${detail ? `  — ${detail}` : ""}`);
  }
}

if (!existsSync(pkg)) {
  console.error(`包不存在：${pkg}\n先跑 pnpm build:workflows`);
  process.exit(1);
}

const manifestPath = join(pkg, "manifest.json");
check("存在 manifest.json", existsSync(manifestPath));
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : {};
const workflows = Array.isArray(manifest.workflows) ? manifest.workflows : [];

check("manifest 类型为 workflows", manifest.kind === "workflows", String(manifest.kind));
check("manifest 带生成时间", Number.isFinite(Date.parse(manifest.generatedAt ?? "")), String(manifest.generatedAt));
check("工作流数量 = 9", workflows.length === 9, String(workflows.length));

const slugs = workflows.map((w) => w.slug);
check("slug 唯一", new Set(slugs).size === slugs.length, `duplicates=${slugs.length - new Set(slugs).size}`);

const dirs = readdirSync(pkg).filter((n) => n !== "manifest.json" && statSync(join(pkg, n)).isDirectory());
const dirSlugs = dirs.filter((n) => n !== "_shared").sort();
check(
  "目录与 manifest 一一对应",
  dirSlugs.length === slugs.length && dirSlugs.every((d) => slugs.includes(d)),
  `dirs=${dirSlugs.length} manifest=${slugs.length}`
);

const shared = join(pkg, "_shared", "orchestration-contract.md");
const sharedBody = existsSync(shared) ? readFileSync(shared, "utf8") : "";
check("共享编排契约存在", sharedBody.length > 200, `${sharedBody.length} bytes`);
check(
  "契约要求编号走只读入口",
  sharedBody.includes("search") && sharedBody.includes("compose") && sharedBody.includes("禁止"),
  "search + compose + 禁止"
);

const RE_FRONT = /^---\r?\n([\s\S]*?)\r?\n---/;
const RE_REF = /`?(?:\.\/)?references\/([\w.-]+\.md)`?/g;

let frontmatterOk = 0;
let descOk = 0;
let triggerOk = 0;
let filesOk = 0;
let refsOk = 0;
let entryOk = 0;
const missing = [];

for (const wf of workflows) {
  const slug = wf.slug;
  const dir = join(pkg, slug);
  const skillPath = join(dir, "SKILL.md");
  if (!existsSync(skillPath)) {
    missing.push(`${slug}/SKILL.md`);
    continue;
  }
  const body = readFileSync(skillPath, "utf8");
  const fm = body.match(RE_FRONT)?.[1] ?? "";
  const name = fm.match(/^name:\s*(\S+)/m)?.[1] ?? "";
  const desc = fm.match(/^description:\s*(.+)$/m)?.[1] ?? "";

  if (name === slug) frontmatterOk += 1;
  else missing.push(`${slug} name=${name || "缺失"}`);
  if (desc.length >= 20) descOk += 1;
  else missing.push(`${slug} description 过短`);
  if (body.includes("触发")) triggerOk += 1;
  else missing.push(`${slug} 缺触发词`);

  // 引用文件必须随包发布
  const refs = [...body.matchAll(RE_REF)].map((m) => m[1]);
  const refMissing = refs.filter((r) => !existsSync(join(dir, "references", r)));
  if (refMissing.length === 0) refsOk += 1;
  else missing.push(`${slug} 缺 references: ${refMissing.join(", ")}`);

  // 必须声明走只读编排入口（承认共享契约链接与「编排入口」措辞）
  if (
    body.includes("orchestration-contract.md") ||
    body.includes("bin/compose.mjs") ||
    body.includes("mediaforge_compose") ||
    body.includes("只读入口") ||
    body.includes("编排入口")
  ) entryOk += 1;
  else missing.push(`${slug} 未声明只读入口`);

  // manifest.files 与真实文件对账
  const declared = (wf.files ?? []).slice().sort();
  const actual = [];
  const walk = (d, prefix = "") => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p, `${prefix}${n}/`);
      else actual.push(`${prefix}${n}`);
    }
  };
  walk(dir);
  const normalized = actual.sort();
  if (declared.length === normalized.length && declared.every((f, i) => f === normalized[i])) filesOk += 1;
  else missing.push(`${slug} files 对不上（manifest ${declared.length} / 实际 ${normalized.length}）`);
}

check("每个 slug 的 name 与目录一致", frontmatterOk === workflows.length, `${frontmatterOk}/${workflows.length}`);
check("每个 SKILL.md 有可用 description", descOk === workflows.length, `${descOk}/${workflows.length}`);
check("每个 SKILL.md 有触发词", triggerOk === workflows.length, `${triggerOk}/${workflows.length}`);
check("references 引用齐全", refsOk === workflows.length, `${refsOk}/${workflows.length}`);
check("都声明了只读编排入口", entryOk === workflows.length, `${entryOk}/${workflows.length}`);
check("manifest 文件清单与产物一致", filesOk === workflows.length, `${filesOk}/${workflows.length}`);

if (missing.length) console.log(`\n缺口：\n  - ${missing.join("\n  - ")}`);
console.log(`\n${passed}/${passed + failed} 通过`);
process.exit(failed ? 1 : 0);
