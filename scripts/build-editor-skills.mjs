#!/usr/bin/env node
/**
 * 构建编辑器类 Skill 包：skills/editor/* → dist/skill-editor/*
 *
 * 和 workflows 包分开：编辑器 skill 带可执行脚本，不是只读编排。
 *
 * 用法：node scripts/build-editor-skills.mjs [--out dist/skill-editor]
 */
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");
const srcRoot = join(repoRoot, "skills", "editor");
const outArg = process.argv.indexOf("--out");
const outDir = outArg > -1 ? resolve(process.argv[outArg + 1]) : join(repoRoot, "dist", "skill-editor");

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

const entries = readdirSync(srcRoot, { withFileTypes: true })
  .filter((d) => d.isDirectory() && !d.name.startsWith("_"))
  .map((d) => d.name)
  .sort();

const manifest = {
  version: "1.0",
  kind: "editor",
  generatedAt: new Date().toISOString(),
  skills: [],
};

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
  manifest.skills.push({ slug, name: meta.name || slug, description: meta.description, files: relFiles });
}

writeFileSync(join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
console.log(JSON.stringify({ ok: true, outDir, count: manifest.skills.length, skills: manifest.skills.map((s) => s.slug) }, null, 2));
