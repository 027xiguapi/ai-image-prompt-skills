#!/usr/bin/env node
/**
 * 一键安装 Milk Tea Circle 的 WorkBuddy Skill 包 + MCP 入口。
 *
 * 由下面这条命令调用（curl 拉取后直接 node 执行）：
 *   curl -fsSL https://raw.githubusercontent.com/027xiguapi/ai-image-prompt-skills/main/scripts/install.mjs | node
 *
 * 做三件事：
 *   1. 从 GitHub Release 下载 mediaforge-workbuddy-v<version>.zip
 *   2. 解压到临时目录，把 skills/ 下各包拷到 WorkBuddy 的 skills 目录
 *   3. 写 ~/.workbuddy-ai/mcp.json 的 mediaforge 条目（合并，不覆盖别的 server）
 *
 * 只读下载 + 写用户目录，不联网跑模型、不发任何请求。重复执行会覆盖同名 skill 目录。
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, cpSync, rmSync, mkdtempSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = "027xiguapi/ai-image-prompt-skills";
const VERSION = process.env.MF_VERSION || "v0.4.0";
const URL = `https://github.com/${REPO}/releases/download/${VERSION}/mediaforge-workbuddy-${VERSION}.zip`;
const HOME = homedir();
const SKILLS_DIR = process.env.MF_SKILLS_DIR || join(HOME, ".workbuddy-ai", "skills");
const MCP_PATH = process.env.MF_MCP_PATH || join(HOME, ".workbuddy-ai", "mcp.json");
const MCP_DIR = join(HOME, ".workbuddy-ai", "mcp");

function log(msg) { process.stdout.write(`\n▸ ${msg}\n`); }
function fail(msg) { process.stderr.write(`\n✗ ${msg}\n`); process.exit(1); }

function download(url, dest) {
  log(`下载 ${url}`);
  if (process.platform === "win32") {
    const r = spawnSync("powershell.exe", ["-NoProfile", "-Command",
      `Invoke-WebRequest -Uri '${url}' -OutFile '${dest}' -UseBasicParsing`], { stdio: "inherit" });
    if (r.status !== 0) fail("下载失败，检查网络或 MF_VERSION");
  } else if (existsSync("/usr/bin/curl")) {
    const r = spawnSync("curl", ["-fsSL", url, "-o", dest], { stdio: "inherit" });
    if (r.status !== 0) fail("下载失败，检查网络或 MF_VERSION");
  } else {
    fail("需要 curl 或 PowerShell 才能下载");
  }
}

function unzip(zip, dest) {
  log("解压");
  if (process.platform === "win32") {
    const r = spawnSync("powershell.exe", ["-NoProfile", "-Command",
      `Expand-Archive -Path '${zip}' -DestinationPath '${dest}' -Force`], { stdio: "inherit" });
    if (r.status !== 0) fail("解压失败");
  } else {
    const r = spawnSync("unzip", ["-q", "-o", zip, "-d", dest], { stdio: "inherit" });
    if (r.status !== 0) fail("解压失败，需要 unzip");
  }
}

function mergeMcp(extractDir) {
  const cfgFile = join(extractDir, "mcp.json.example");
  if (!existsSync(cfgFile)) return;
  let existing = {};
  if (existsSync(MCP_PATH)) {
    try { existing = JSON.parse(readFileSync(MCP_PATH, "utf8")); }
    catch { fail(`${MCP_PATH} 不是合法 JSON，请手动处理后再运行`); }
  }
  const sample = JSON.parse(readFileSync(cfgFile, "utf8"));
  const entry = (sample.mcpServers || sample).mediaforge;
  if (!entry) return;
  const mcpMjs = join(extractDir, "mcp", "mediaforge-mcp.mjs");
  mkdirSync(join(HOME, ".workbuddy-ai"), { recursive: true });
  // MCP bundle 必须持久化到用户目录，否则临时目录清理后入口失效
  if (existsSync(join(extractDir, "mcp"))) {
    if (existsSync(MCP_DIR)) rmSync(MCP_DIR, { recursive: true, force: true });
    cpSync(join(extractDir, "mcp"), MCP_DIR, { recursive: true });
  }
  const installedMjs = join(MCP_DIR, "mediaforge-mcp.mjs");
  log(`写 MCP 配置 ${MCP_PATH}`);
  existing.mcpServers = existing.mcpServers || {};
  existing.mcpServers.mediaforge = {
    command: entry.command || "node",
    args: existsSync(installedMjs) ? [installedMjs] : entry.args,
    env: { ...(entry.env || {}), MEDIAFORGE_STUDIO_DIR: join(MCP_DIR, "studio") },
  };
  writeFileSync(MCP_PATH, JSON.stringify(existing, null, 2) + "\n", "utf8");
}

async function main() {
  const tmp = mkdtempSync(join(tmpdir(), "mf-install-"));
  const zip = join(tmp, "mf.zip");
  const dir = join(tmp, "pkg");
  mkdirSync(dir, { recursive: true });
  try {
    download(URL, zip);
    unzip(zip, dir);
    mkdirSync(SKILLS_DIR, { recursive: true });
    const src = join(dir, "skills");
    if (!existsSync(src)) fail("包内没有 skills/ 目录");
    let count = 0;
    for (const name of readdirSync(src)) {
      const from = join(src, name);
      const to = join(SKILLS_DIR, name);
      if (existsSync(to)) rmSync(to, { recursive: true, force: true });
      cpSync(from, to, { recursive: true });
      count++;
    }
    log(`已安装 ${count} 个 skill 到 ${SKILLS_DIR}`);
    mergeMcp(dir);
    log("完成。重启 WorkBuddy 会话后 skills 生效；MCP 需在连接器页点「信任」。");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch((e) => fail(String(e)));
