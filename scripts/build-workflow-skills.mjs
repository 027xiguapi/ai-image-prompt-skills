#!/usr/bin/env node
/**
 * 构建 B 层工作流 SKILL 包：skills/workflows/* → dist/skill-workflows/*
 *
 * 只做只读拷贝与清单生成，不联网、不写业务数据。远端 Python 脚本不在本流程内。
 *
 * 用法：node scripts/build-workflow-skills.mjs [--out dist/skill-workflows]
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync, statSync, copyFileSync, rmSync } from "node:fs";
import { dirname, join, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");
const srcRoot = join(repoRoot, "skills", "workflows");

const outArg = process.argv.indexOf("--out");
const outDir = outArg > -1 ? resolve(process.argv[outArg + 1]) : join(repoRoot, "dist", "skill-workflows");

function walkFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

function parseFrontmatter(md) {
  const text = readFileSync(md, "utf8");
  const match = text.match(/^---\n([\s\S]*?)\n---/);
  const meta = { name: "", description: "" };
  if (!match) return meta;
  for (const line of match[1].split("\n")) {
    const m = line.match(/^(name|description):\s*(.*)$/);
    if (m) meta[m[1]] = m[2].trim();
  }
  return meta;
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const allDirs = readdirSync(srcRoot, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();
const sharedDirs = allDirs.filter((n) => n.startsWith("_"));
const entries = allDirs.filter((n) => !n.startsWith("_"));

const manifest = {
  version: "1.0",
  kind: "workflows",
  generatedAt: new Date().toISOString(),
  workflows: [],
};

for (const slug of sharedDirs) {
  const srcDir = join(srcRoot, slug);
  const destDir = join(outDir, slug);
  for (const file of walkFiles(srcDir)) {
    const dest = join(destDir, relative(srcDir, file));
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(file, dest);
  }
}

for (const slug of entries) {
  const srcDir = join(srcRoot, slug);
  const destDir = join(outDir, slug);
  const files = walkFiles(srcDir);
  const relFiles = files.map((f) => relative(srcDir, f).replace(/\\/g, "/"));

  for (const file of files) {
    const dest = join(destDir, relative(srcDir, file));
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(file, dest);
  }

  const skillMd = files.find((f) => f.endsWith("SKILL.md"));
  const meta = skillMd ? parseFrontmatter(skillMd) : { name: slug, description: "" };
  manifest.workflows.push({
    slug,
    name: meta.name || slug,
    description: meta.description,
    files: relFiles,
  });
}

writeFileSync(join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
console.log(JSON.stringify({ ok: true, outDir, count: manifest.workflows.length, workflows: manifest.workflows.map((w) => w.slug) }, null, 2));
