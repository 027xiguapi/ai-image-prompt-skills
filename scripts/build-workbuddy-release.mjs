#!/usr/bin/env node
/**
 * 打 WorkBuddy 专用发布包（对齐 handraw-style 的 build_workbuddy_release.py）。
 *
 * 产物：dist/milktea-workbuddy-v<version>.zip
 *   README.md            安装说明（把 zip 发给 Agent / 手动解压两步）
 *   mcp.json.example     MCP 配置模板（<INSTALL_DIR> 占位符）
 *   MANIFEST.md          清单：文件数 / 体积 / 构建指纹 / 关键文件校验
 *   skills/              12 个 SKILL.md（4 主 skill + 8 workflow + _shared）
 *   mcp/                 自包含 milktea-mcp.mjs（单文件 bundle）
 *
 * 不含源码、node_modules、上游原图（github/）、web 缓存（.next）。
 * 校验：关键文件存在、目录深度、SKILL.md 计数。
 * 纯 Node 内置模块实现 ZIP（zlib.deflateRaw + 手写 local/central header），跨平台无依赖。
 *
 * 用法：node scripts/build-workbuddy-release.mjs [--out <path>]
 */
import { deflateRawSync } from "node:zlib";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync, existsSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");
const version = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")).version ?? "0.0.0";
const outIndex = process.argv.indexOf("--out");
const zipPath = outIndex > -1
  ? resolve(process.argv[outIndex + 1])
  : join(repoRoot, "dist", `milktea-workbuddy-v${version}.zip`);

function fingerprint() {
  try {
    const sha = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
    const dirty = execFileSync("git", ["status", "--porcelain"], { cwd: repoRoot, encoding: "utf8" }).trim().length > 0;
    return dirty ? `${sha}-dirty` : sha;
  } catch {
    return "nogit";
  }
}
const gitSha = fingerprint();

/* ---------------- CRC32（ZIP 用） ---------------- */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

/* ---------------- 收集文件 ---------------- */

const entries = []; // { name, data, crc, comp }
function addFile(name, data) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data, "utf8");
  entries.push({ name: name.split(sep).join("/"), data: buf, crc: crc32(buf), comp: deflateRawSync(buf, { level: 6 }) });
}
function addDir(srcDir, prefix) {
  for (const name of readdirSync(srcDir, { withFileTypes: true })) {
    const abs = join(srcDir, name.name);
    const rel = `${prefix}/${name.name}`;
    if (name.isDirectory()) addDir(abs, rel);
    else if (name.isFile()) addFile(rel, readFileSync(abs));
  }
}

/* ---------------- 关键文件校验 ---------------- */

// [安装后的目录名, 源码产物相对 dist/ 的路径]
const SKILLS = [
  ["milktea-image", "skill-image"],
  ["milktea-audio", "skill-audio"],
  ["milktea-video", "skill-video"],
  ["milktea-library", "skill-library"],
  ["layered-deliver", "skill-editor/layered-deliver"],
  ["ai-lighting-director", "skill-workflows/ai-lighting-director"],
  ["article-cover-designer", "skill-workflows/article-cover-designer"],
  ["article-illustration-planner", "skill-workflows/article-illustration-planner"],
  ["couple-photo-orchestrator", "skill-workflows/couple-photo-orchestrator"],
  ["ip-designer", "skill-workflows/ip-designer"],
  ["poster-prompt-generator", "skill-workflows/poster-prompt-generator"],
  ["release-illustration-planner", "skill-workflows/release-illustration-planner"],
  ["style-business-analyzer", "skill-workflows/style-business-analyzer"],
  ["style-fusion-prompter", "skill-workflows/style-fusion-prompter"],
];
const dist = join(repoRoot, "dist");
const checks = [];
for (const [name, src] of SKILLS) {
  checks.push([`skills/${name}/SKILL.md`, existsSync(join(dist, src, "SKILL.md"))]);
}
checks.push(["skills/_shared/orchestration-contract.md", existsSync(join(dist, "skill-workflows", "_shared", "orchestration-contract.md"))]);
checks.push(["mcp/milktea-mcp.mjs", existsSync(join(dist, "milktea-mcp", "bin", "milktea-mcp.mjs"))]);
const failed = checks.filter(([, ok]) => !ok);
if (failed.length) {
  console.error("关键产物缺失，先跑 pnpm build:all：");
  for (const [p] of failed) console.error(`  ${p}`);
  process.exit(1);
}

/* ---------------- 写入 skill / mcp ---------------- */

for (const [name, src] of SKILLS) addDir(join(dist, src), `skills/${name}`);
addDir(join(dist, "skill-workflows", "_shared"), "skills/_shared");
addFile("mcp/milktea-mcp.mjs", readFileSync(join(dist, "milktea-mcp", "bin", "milktea-mcp.mjs")));

/* ---------------- 根目录文档 ---------------- */

const mcpExample = `{
  "mcpServers": {
    "milktea": {
      "command": "node",
      "args": ["<INSTALL_DIR>/mcp/milktea-mcp.mjs"],
      "env": { "MILKTEA_STUDIO_DIR": "<INSTALL_DIR>/studio" }
    }
  }
}
`;
addFile("mcp.json.example", mcpExample);

const readme = `# MilkTea · WorkBuddy 安装包（v${version}，${gitSha}）

把本 zip 解压到任意目录（下称 <INSTALL_DIR>），得到 skills/ 与 mcp/ 两部分。

## 方式 A · 交给 Agent 自动安装（推荐）

把本 zip 发给 WorkBuddy，说：

> 帮我把这个 skill 包装到 WorkBuddy：把 skills/ 下所有目录复制到 ~/.workbuddy/skills/，把 mcp.json.example 里的 <INSTALL_DIR> 换成本 zip 的解压绝对路径后写到 ~/.workbuddy/mcp.json，然后重启会话。

## 方式 B · 手动安装

1. 复制 skills/ 下**所有**子目录（含 _shared）到 ~/.workbuddy/skills/。
2. 把 mcp.json.example 的 <INSTALL_DIR> 换成解压绝对路径，写到 ~/.workbuddy/mcp.json。
3. 重启 WorkBuddy 会话；MCP 需在客户端顶部自定义连接器入口点一次「信任」。

## 验证

- Skill：让 Agent 回答「B-01 是什么组合？」——应能报出动作、风格、规格、参数、约束。
- MCP：调用 milktea_domains，应看到 image / video / audio 三域、loadErrors: 0、9 个工具。

## 边界

- 需要 Node ≥ 22.18。
- MCP 的本地图像动作（压缩 / 放大 / OCR）另需 sharp 与 tesseract.js；其余工具与编排不依赖。
- 图库 skill 含 2040 条参考图，体积约 76 MB；如需更轻的分发可只装 4 个主 skill。

详见 MANIFEST.md 与项目 docs/01-接入指南.md。
`;
addFile("README.md", readme);

/* ---------------- MANIFEST（作为 zip 条目） ---------------- */

const maxDepth = Math.max(...entries.map((e) => e.name.split("/").length));
const totalBytes = entries.reduce((n, e) => n + e.data.length, 0);
const skillCount = entries.filter((e) => /(^|\/)SKILL\.md$/.test(e.name)).length;
const manifest = `# MilkTea WorkBuddy 发布包清单

- 版本：v${version}（${gitSha}）
- 构建时间：${new Date().toISOString()}
- 文件数：${entries.length}
- 解压后体积：${(totalBytes / 1024 / 1024).toFixed(2)} MB
- SKILL.md 数：${skillCount}
- 最大目录深度：${maxDepth} 层
- 检查：${failed.length === 0 ? "全部关键文件存在" : "有缺失"}

## 内容

| 路径 | 说明 |
|---|---|
| skills/milktea-image · audio · video · library | 4 个主 skill（只读编排 + 参考字典） |
| skills/*（8 个） + _shared | 8 个工作流 skill 与共享编排契约 |
| mcp/milktea-mcp.mjs | 自包含 MCP bundle（stdio，9 工具） |
| mcp.json.example | WorkBuddy MCP 配置模板，替换 <INSTALL_DIR> |
| README.md | 安装与验证步骤 |

## 关键文件校验

${checks.map(([p, ok]) => `- ${ok ? "OK" : "MISSING"}  ${p}`).join("\n")}

## 一致性

Skill 的 bin/compose.mjs 与 MCP bundle 在构建时内联了 catalog 与 git 指纹（${gitSha}）。
若与仓库版本不一致，重跑 \`pnpm build:all && pnpm build:workbuddy\`。
`;
addFile("MANIFEST.md", manifest);

/* ---------------- ZIP 编码（UTF-8 flag，跨平台） ---------------- */

function dosDateTime(d = new Date()) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}
const { time, date } = dosDateTime();
const chunks = [];
const central = [];
let offset = 0;
for (const e of entries) {
  const nb = Buffer.from(e.name, "utf8");
  const lh = Buffer.alloc(30);
  lh.writeUInt32LE(0x04034b50, 0);
  lh.writeUInt16LE(20, 4);
  lh.writeUInt16LE(0x0800, 6); // UTF-8 filename
  lh.writeUInt16LE(8, 8); // deflate
  lh.writeUInt16LE(time, 10);
  lh.writeUInt16LE(date, 12);
  lh.writeUInt32LE(e.crc, 14);
  lh.writeUInt32LE(e.comp.length, 18);
  lh.writeUInt32LE(e.data.length, 22);
  lh.writeUInt16LE(nb.length, 26);
  lh.writeUInt16LE(0, 28);
  chunks.push(lh, nb, e.comp);

  const ch = Buffer.alloc(46);
  ch.writeUInt32LE(0x02014b50, 0);
  ch.writeUInt16LE(20, 4);
  ch.writeUInt16LE(20, 6);
  ch.writeUInt16LE(0x0800, 8);
  ch.writeUInt16LE(8, 10);
  ch.writeUInt16LE(time, 12);
  ch.writeUInt16LE(date, 14);
  ch.writeUInt32LE(e.crc, 16);
  ch.writeUInt32LE(e.comp.length, 20);
  ch.writeUInt32LE(e.data.length, 24);
  ch.writeUInt16LE(nb.length, 28);
  ch.writeUInt16LE(0, 30);
  ch.writeUInt16LE(0, 32);
  ch.writeUInt16LE(0, 34);
  ch.writeUInt16LE(0, 36);
  ch.writeUInt32LE(0, 38);
  ch.writeUInt32LE(offset, 42);
  central.push(ch, nb);

  offset += lh.length + nb.length + e.comp.length;
}
const cdSize = central.reduce((n, b) => n + b.length, 0);
const eocd = Buffer.alloc(22);
eocd.writeUInt32LE(0x06054b50, 0);
eocd.writeUInt16LE(entries.length, 8);
eocd.writeUInt16LE(entries.length, 10);
eocd.writeUInt32LE(cdSize, 12);
eocd.writeUInt32LE(offset, 16);

writeFileSync(zipPath, Buffer.concat([...chunks, ...central, eocd]));

console.log(JSON.stringify({
  ok: true,
  zip: relative(repoRoot, zipPath).split(sep).join("/"),
  version,
  git: gitSha,
  entries: entries.length,
  skills: skillCount,
  maxDepth,
  uncompressedMB: +(totalBytes / 1024 / 1024).toFixed(2),
  zipMB: +(statSync(zipPath).size / 1024 / 1024).toFixed(2),
}, null, 2));
