#!/usr/bin/env node
/**
 * 构建自包含的 MCP stdio server：dist/mediaforge-mcp/bin/mediaforge-mcp.mjs
 *
 * 与源码入口（packages/adapter-mcp/bin/）的区别：
 *   - 源码入口依赖整个仓库 + node_modules + Node ≥22.18 的类型剥离
 *   - 本产物把 server、gateway、kernel、studio 与三域 catalog 快照打进单个 .mjs，
 *     装到任意目录即可运行，不需要 node_modules
 *
 * 两个关键处理：
 *   1. catalog 内联：gateway 默认从磁盘读域目录 JSON，bundle 后路径会失效。
 *      用虚拟模块把 @mediaforge/gateway 换成注入 catalog 的 shim。
 *   2. 安装根注入：server 原本按 import.meta.url 上溯三层推算仓库根，bundle 后
 *      位置不同。启动器写入 MEDIAFORGE_REPO_ROOT，server 优先读它。
 *
 * 软依赖：sharp / tesseract.js 不进 bundle，只有用到 LocalImageExecutor 的
 * 本地动作（压缩 / OCR / 放大等）才需要，缺失时不影响其余工具。
 * 关键是"按需加载"：executor-local 顶部静态 import sharp，若原样 external，
 * bundle 一启动就会因为找不到 sharp 而崩。这里用虚拟模块把它换成懒加载 shim，
 * 启动零依赖，真正调用本地动作时才 require，失败给可操作的提示。
 *
 * 用法：node scripts/build-mcp-bundle.mjs
 */
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** esbuild 只认正斜杠绝对路径（Windows 上反斜杠会被当成转义） */
const asImport = (p) => p.replace(/\\/g, "/");

import { loadDomainCatalog, serializeCatalog } from "../packages/kernel/src/catalog.ts";
import { imageModule, imageCatalogDir } from "../packages/domain-image/src/index.ts";
import { videoModule, videoCatalogDir } from "../packages/domain-video/src/index.ts";
import { audioModule, audioCatalogDir } from "../packages/domain-audio/src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");
const outDir = join(repoRoot, "dist", "mediaforge-mcp");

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
  return JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")).version ?? "0.0.0";
}

const plains = [imageModule, videoModule, audioModule].map((module, i) => {
  const dir = [imageCatalogDir, videoCatalogDir, audioCatalogDir][i];
  return serializeCatalog(loadDomainCatalog(module, dir));
});
const broken = plains.filter((c) => c.loadErrors.length > 0);
if (broken.length) {
  console.error("catalog 结构有错，先跑 node packages/gateway/src/cli.ts validate：");
  for (const c of broken) console.error(`  ${c.domain}: ${c.loadErrors.join("; ")}`);
  process.exit(1);
}

const version = readVersion();
const sha = gitFingerprint();

/** gateway 替身：用内联 catalog 建网关，不读磁盘；本地执行器照常注入，sharp 由懒加载 shim 兜底 */
const gatewayShim = `
import { createGatewayCore } from ${JSON.stringify(asImport(join(repoRoot, "packages/gateway/src/core.ts")))};
import { hydrateCatalog } from ${JSON.stringify(asImport(join(repoRoot, "packages/kernel/src/catalog.ts")))};
import { LocalImageExecutor } from ${JSON.stringify(asImport(join(repoRoot, "packages/executor-local/src/index.ts")))};
import { CATALOGS } from "#mediaforge-catalogs";

const loaded = {};
for (const plain of CATALOGS) loaded[plain.domain] = hydrateCatalog(plain);

export function createGateway(options = {}) {
  return createGatewayCore({
    ...options,
    catalogs: options.catalogs ?? loaded,
    extraExecutors: options.extraExecutors ?? [new LocalImageExecutor()],
    version: options.version ?? ${JSON.stringify(version)},
  });
}
export { DOMAINS } from ${JSON.stringify(asImport(join(repoRoot, "packages/gateway/src/core.ts")))};
`;

/** 启动器：对齐源码 bin 的 --help / --version，并注入安装根 */
const launcher = `
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const selfPath = fileURLToPath(import.meta.url);
const installRoot = join(dirname(selfPath), "..");
process.env.MEDIAFORGE_REPO_ROOT ??= installRoot;
process.env.MEDIAFORGE_STUDIO_DIR ??= join(installRoot, "studio");

const argv = process.argv.slice(2);
if (argv.includes("--help") || argv.includes("-h")) {
  process.stdout.write([
    "MediaForge MCP server (stdio, self-contained)",
    "",
    "在 MCP 客户端里这样配置：",
    "  command: node",
    "  args:    [" + JSON.stringify(selfPath) + "]",
    "  env:     MEDIAFORGE_STUDIO_DIR=" + join(installRoot, "studio"),
    "",
    "stdout 只输出 JSON-RPC 帧，日志走 stderr。",
    "",
  ].join("\\n"));
  process.exit(0);
}
if (argv.includes("--version") || argv.includes("-v")) {
  process.stdout.write(${JSON.stringify(version)} + "\\n");
  process.exit(0);
}

try { process.chdir(installRoot); } catch {}

await import("./server.ts");
`;

/** sharp 懒加载替身：保持 executor-local 的 `sharp(input)` 调用形式不变，只是把真实 require 推迟到首次调用 */
const sharpShim = `
import { createRequire } from "node:module";
const nodeRequire = createRequire(import.meta.url);
let real;
function load() {
  if (real) return real;
  try {
    real = nodeRequire("sharp");
  } catch {
    throw new Error("[mediaforge] 本地图像动作（压缩/尺寸/放大/抠图/OCR 等）需要 sharp。请在安装目录执行 npm install sharp 后重试；其余工具不受影响。");
  }
  return real;
}
export default function sharp(...args) { return load()(...args); }
`;

function bundlePlugin() {
  return {
    name: "mediaforge-mcp-bundle",
    setup(b) {
      b.onResolve({ filter: /^#mediaforge-catalogs$/ }, () => ({ path: "catalogs", namespace: "mf" }));
      b.onLoad({ filter: /^catalogs$/, namespace: "mf" }, () => ({
        contents: `export const CATALOGS = ${JSON.stringify(plains)};`,
        loader: "js",
      }));
      b.onResolve({ filter: /^@mediaforge\/gateway$/ }, () => ({ path: "gateway-shim", namespace: "mf" }));
      b.onLoad({ filter: /^gateway-shim$/, namespace: "mf" }, () => ({ contents: gatewayShim, loader: "js", resolveDir: repoRoot }));
      b.onResolve({ filter: /^sharp$/ }, () => ({ path: "sharp-shim", namespace: "mf" }));
      b.onLoad({ filter: /^sharp-shim$/, namespace: "mf" }, () => ({ contents: sharpShim, loader: "js" }));
    },
  };
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(join(outDir, "bin"), { recursive: true });

// 启动器先作为临时入口写进源码包的同级目录，让 "./server.ts" 能被 esbuild 正常解析；
// 构建完即删除，产物目录里只留一个 .mjs。
const tempEntry = join(repoRoot, "packages", "adapter-mcp", "src", "_bundle-launcher.ts");
writeFileSync(tempEntry, launcher);

let result;
try {
  result = await build({
    entryPoints: [tempEntry],
    outfile: join(outDir, "bin", "mediaforge-mcp.mjs"),
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    legalComments: "none",
    charset: "utf8",
    external: ["tesseract.js"],
    plugins: [bundlePlugin()],
    define: { __MF_VERSION__: JSON.stringify(version) },
    banner: {
      js: `#!/usr/bin/env node\n// MediaForge MCP self-contained bundle ${version}+${sha} — 由 scripts/build-mcp-bundle.mjs 生成，勿手改。`,
    },
    metafile: true,
    logLevel: "warning",
  });
} finally {
  rmSync(tempEntry, { force: true });
}

const file = join(outDir, "bin", "mediaforge-mcp.mjs");
const bytes = statSync(file).size;
const contentHash = createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 12);

const readme = `# MediaForge MCP（自包含）

单文件 stdio server，不需要 node_modules，不需要仓库源码。

\`\`\`json
{
  "mcpServers": {
    "mediaforge": {
      "command": "node",
      "args": ["<本目录>/bin/mediaforge-mcp.mjs"],
      "env": { "MEDIAFORGE_STUDIO_DIR": "<本目录>/studio" }
    }
  }
}
\`\`\`

- 产物版本：${version}+${sha}
- 构建时间：${new Date().toISOString()}
- 工具：domains / search / compose / run / gallery / ops / timeline / snapshot / capabilities
- 需要 Node ≥ 22.18
- \`run\` 的本地动作（压缩 / 放大 / 抠图等）需要在本目录 \`npm install sharp\`；
  OCR 另外需要 \`npm install tesseract.js\`。两者都是懒加载，不装也能启动，
  只是用到对应工具时才报错；其余编排与模型执行目标完全不受影响
- 画廊与快照写在 MEDIAFORGE_STUDIO_DIR，默认本包下的 studio/
`;
writeFileSync(join(outDir, "README.md"), readme);

const meta = {
  version,
  git: sha,
  builtAt: new Date().toISOString(),
  bundle: "bin/mediaforge-mcp.mjs",
  bytes,
  sha256_12: contentHash,
  inputs: Object.keys(result.metafile.inputs).length,
  external: ["tesseract.js"],
  softDeps: ["sharp (懒加载，首次用本地图像动作时才 require)", "tesseract.js (OCR 时按需 import)"],
  requiresNode: ">=22.18",
  tools: 9,
};
writeFileSync(join(outDir, "meta.json"), `${JSON.stringify(meta, null, 2)}\n`);

console.log(JSON.stringify({ ok: true, outDir, file, bytes, sha256_12: contentHash, version, git: sha, inputs: meta.inputs }, null, 2));
