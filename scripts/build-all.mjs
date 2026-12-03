#!/usr/bin/env node
/**
 * 一键构建全部分发产物（clone 仓库后只需这一条命令）。
 *
 * 借鉴 handraw-style 的约定：仓库里只有源码 + 构建脚本，产物不进 git。
 * 访客 / Agent clone 后跑 `pnpm build:all`，即可得到与本机一致的 dist/。
 *
 * 步骤：内核 validate → 三域 skill → MCP bundle → library skill → workflow skills → 三个 verify。
 * 任一步失败立即停，退出码非 0；成功输出各产物体积与构建指纹。
 *
 * 用法：node scripts/build-all.mjs [--skip-verify]
 */
import { execFileSync } from "node:child_process";
import { readFileSync, statSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");
const node = process.execPath;
const skipVerify = process.argv.includes("--skip-verify");

function fingerprint() {
  try {
    const sha = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
    const dirty = execFileSync("git", ["status", "--porcelain"], { cwd: repoRoot, encoding: "utf8" }).trim().length > 0;
    return dirty ? `${sha}-dirty` : sha;
  } catch {
    return "nogit";
  }
}

const version = (() => {
  try {
    return JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")).version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
})();

const steps = [
  ["validate-内核", ["packages/gateway/src/cli.ts", "validate"]],
  ["build-三域skill", ["scripts/build-skill-bundle.mjs"]],
  ["export-三域skill", ["packages/gateway/src/cli.ts", "export", "--out", "dist"]],
  ["build-mcp", ["scripts/build-mcp-bundle.mjs"]],
  ["build-library", ["scripts/build-library-skill.mjs"]],
  ["build-workflows", ["scripts/build-workflow-skills.mjs"]],
  ["build-editor", ["scripts/build-editor-skills.mjs"]],
];

if (!skipVerify) {
  steps.push(
    ["verify-skill", ["scripts/verify-skill.mjs"]],
    ["verify-library", ["scripts/verify-library-skill.mjs"]],
    ["verify-workflows", ["scripts/verify-workflows.mjs"]],
  );
}

const artifacts = [
  "dist/skill-image/SKILL.md",
  "dist/skill-video/SKILL.md",
  "dist/skill-audio/SKILL.md",
  "dist/skill-library/SKILL.md",
  "dist/milktea-mcp/bin/milktea-mcp.mjs",
  "dist/skill-workflows/manifest.json",
  "dist/skill-editor/manifest.json",
];

console.log(`MilkTea build-all  v${version}  git=${fingerprint()}`);
console.log(`cwd=${repoRoot}\n`);

const started = Date.now();
for (let i = 0; i < steps.length; i++) {
  const [label, args] = steps[i];
  process.stdout.write(`[${i + 1}/${steps.length}] ${label} ... `);
  const t = Date.now();
  try {
    execFileSync(node, args, { cwd: repoRoot, stdio: "pipe", encoding: "utf8", timeout: 300000 });
    console.log(`OK (${((Date.now() - t) / 1000).toFixed(1)}s)`);
  } catch (err) {
    console.log("FAILED");
    if (err.stdout) process.stdout.write(err.stdout);
    if (err.stderr) process.stderr.write(err.stderr);
    console.error(`\n构建中断于步骤 ${i + 1}: ${label}`);
    console.error(`命令: node ${args.join(" ")}`);
    process.exit(1);
  }
}

console.log("\n产物核对:");
let missing = 0;
for (const rel of artifacts) {
  const abs = join(repoRoot, rel);
  if (!existsSync(abs)) {
    console.log(`  MISSING  ${rel}`);
    missing++;
    continue;
  }
  const kb = (statSync(abs).size / 1024).toFixed(1);
  console.log(`  OK       ${rel}  (${kb} KB)`);
}
if (missing > 0) {
  console.error(`\n${missing} 个关键产物缺失`);
  process.exit(1);
}

console.log(`\nDONE  ${((Date.now() - started) / 1000).toFixed(1)}s  产物在 ${join(repoRoot, "dist")}`);
