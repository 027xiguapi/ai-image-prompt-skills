#!/usr/bin/env node
/**
 * MediaForge MCP 标准入口（stdio）。
 *
 * 所有 MCP 客户端（豆包自定义连接器 / Codex / Claude Code / Cursor / 千文）统一用这一个入口，
 * 配置只需要三件事：
 *   命令  command = node
 *   参数  args    = ["<仓库根>/packages/adapter-mcp/bin/mediaforge-mcp.mjs"]
 *   环境  env     = { "MEDIAFORGE_STUDIO_DIR": "<仓库根>/studio" }（可选）
 *
 * 入口只做两件事：把工作目录对齐到仓库根（客户端拉起子进程时的 cwd 不可控），
 * 再把 src/server.ts 加载起来。协议实现全部留在 server.ts，不在这里分叉。
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const serverEntry = join(repoRoot, "packages", "adapter-mcp", "src", "server.ts");

const argv = process.argv.slice(2);
const selfPath = fileURLToPath(import.meta.url);
if (argv.includes("--help") || argv.includes("-h")) {
  process.stdout.write(
    [
      "MediaForge MCP server (stdio)",
      "",
      "在 MCP 客户端里这样配置：",
      `  command: node`,
      `  args:    ["${selfPath}"]`,
      `  env:     MEDIAFORGE_STUDIO_DIR=${join(repoRoot, "studio")}`,
      "",
      "注意：stdout 只输出 JSON-RPC 帧，日志走 stderr。",
      "",
    ].join("\n"),
  );
  process.exit(0);
}
if (argv.includes("--version") || argv.includes("-v")) {
  process.stdout.write("0.4.0\n");
  process.exit(0);
}

if (!existsSync(serverEntry)) {
  console.error(`MediaForge MCP: 找不到 ${serverEntry}，按入口位置推算的仓库根是 ${repoRoot}`);
  process.exit(1);
}

// 客户端 cwd 不可控，先对齐到仓库根；资产路径在 server 侧还有一层兜底解析
try {
  process.chdir(repoRoot);
} catch (e) {
  console.error(`MediaForge MCP: 切换到仓库根失败（${e instanceof Error ? e.message : String(e)}），继续用当前目录`);
}

await import(pathToFileURL(serverEntry).href);
