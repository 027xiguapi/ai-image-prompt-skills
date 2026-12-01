#!/usr/bin/env node
/**
 * 构建 SKILL 包内的只读编排入口：dist/.skill-bundle/bin/compose.mjs
 *
 * 做什么：
 *   1. 从仓库真实 catalog 载出快照（结构校验在构建时跑过一遍）
 *   2. 把快照内联进 bundle（装到任何目录都不读磁盘）
 *   3. 用 esbuild 打包 core.ts + argv.ts + skill-cli.ts，注入版本号与构建指纹
 *
 * 不做什么：
 *   - 不打执行器（sharp / tesseract 不进包）
 *   - 不打 studio / MCP / 工作台
 *
 * 用法：node scripts/build-skill-bundle.mjs [--out dist/.skill-bundle]
 */
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { loadDomainCatalog, serializeCatalog } from "../packages/kernel/src/catalog.ts";
import { imageModule, imageCatalogDir } from "../packages/domain-image/src/index.ts";
import { videoModule, videoCatalogDir } from "../packages/domain-video/src/index.ts";
import { audioModule, audioCatalogDir } from "../packages/domain-audio/src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");

const outArg = process.argv.indexOf("--out");
const outDir = outArg > -1 ? resolve(process.argv[outArg + 1]) : join(repoRoot, "dist", ".skill-bundle");

/** 构建指纹：git 短 sha + 工作区是否脏，用来判断"包和仓库是不是同一份" */
function gitFingerprint() {
  try {
    const sha = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
    const dirty = execFileSync("git", ["status", "--porcelain"], { cwd: repoRoot, encoding: "utf8" }).trim().length > 0;
    return dirty ? `${sha}-dirty` : sha;
  } catch {
    return "nogit";
  }
}

function readVersion() {
  const raw = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8"));
  return raw.version ?? "0.0.0";
}

function loadCatalogs() {
  return [
    [imageModule, imageCatalogDir],
    [videoModule, videoCatalogDir],
    [audioModule, audioCatalogDir],
  ].map(([module, dir]) => serializeCatalog(loadDomainCatalog(module, dir)));
}

/** 把 catalog 快照作为虚拟模块塞进 bundle */
function catalogsPlugin(plains) {
  return {
    name: "mediaforge-catalogs",
    setup(b) {
      b.onResolve({ filter: /^#mediaforge-catalogs$/ }, () => ({ path: "catalogs", namespace: "mf" }));
      b.onLoad({ filter: /^catalogs$/, namespace: "mf" }, () => ({
        contents: `export const CATALOGS = ${JSON.stringify(plains)};`,
        loader: "js",
      }));
    },
  };
}

const plains = loadCatalogs();
const version = readVersion();
const sha = gitFingerprint();

const broken = plains.filter((c) => c.loadErrors.length > 0);
if (broken.length > 0) {
  console.error("catalog 结构有错，先跑 node packages/gateway/src/cli.ts validate：");
  for (const c of broken) console.error(`  ${c.domain}: ${c.loadErrors.join("; ")}`);
  process.exit(1);
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(join(outDir, "bin"), { recursive: true });

const result = await build({
  entryPoints: [join(repoRoot, "packages/gateway/src/skill-cli.ts")],
  outfile: join(outDir, "bin", "compose.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  legalComments: "none",
  charset: "utf8",
  plugins: [catalogsPlugin(plains)],
  define: {
    __MF_VERSION__: JSON.stringify(version),
    __MF_SHA__: JSON.stringify(sha),
  },
  banner: {
    js: `// MediaForge SKILL bundle ${version}+${sha} — 只读编排，不联网不写盘。由 scripts/build-skill-bundle.mjs 生成，勿手改。`,
  },
  metafile: true,
  logLevel: "warning",
});

const file = join(outDir, "bin", "compose.mjs");
const bytes = statSync(file).size;
const contentHash = createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 12);

const meta = {
  version,
  git: sha,
  builtAt: new Date().toISOString(),
  bundle: "bin/compose.mjs",
  bytes,
  sha256_12: contentHash,
  domains: Object.fromEntries(
    plains.map((c) => [
      c.domain,
      {
        actions: c.actions.length,
        styles: c.styles.length,
        specs: c.specs.length,
        params: c.params.length,
        constraints: c.constraints.length,
        bundles: c.bundles.length,
        colors: c.colors.length,
        rules: c.rules.length,
      },
    ]),
  ),
  readOnly: ["domains", "validate", "list", "build", "search", "--version"],
  refused: ["run", "studio", "gallery", "plan", "export"],
};
writeFileSync(join(outDir, "meta.json"), `${JSON.stringify(meta, null, 2)}\n`);

const inputs = Object.keys(result.metafile.inputs).length;
console.log(JSON.stringify({ ok: true, outDir, file, bytes, sha256_12: contentHash, version, git: sha, inputs }, null, 2));
