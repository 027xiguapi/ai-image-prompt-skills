/**
 * 自包含 MCP bundle 的交付路径测试。
 *
 * 覆盖三个曾经踩过的坑：
 *   1. bundle 脱离仓库目录也能启动（sharp 不能是启动期的硬依赖）；
 *   2. bundle 的 catalog 是内联的，不读磁盘 JSON；
 *   3. bundle 的 run 用真实的 LocalImageExecutor，不是 mock。
 *
 * 测试把 bundle 复制到系统临时目录，用 NODE_PATH 指向仓库 node_modules
 * 提供 sharp —— 这样既验证了"脱离仓库目录"，又不用每次 npm install。
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtemp, rm, copyFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import sharp from "sharp";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..", "..");
const bundleSrc = join(repoRoot, "dist", "mediaforge-mcp", "bin", "mediaforge-mcp.mjs");

let child: ChildProcessWithoutNullStreams;
let outsideDir: string;
let fixture: string;
let nextId = 1;
const pending = new Map<number, (frame: Record<string, unknown>) => void>();

function call(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>> {
  const id = nextId++;
  const frame: Record<string, unknown> = { jsonrpc: "2.0", id, method };
  if (params) frame.params = params;
  const promise = new Promise<Record<string, unknown>>((resolve) => pending.set(id, resolve));
  child.stdin.write(`${JSON.stringify(frame)}\n`);
  return promise;
}

function textOf(res: Record<string, unknown>): string {
  const content = (res.result as { content?: Array<{ text?: string }> })?.content ?? [];
  return String(content.find((c) => c.text)?.text ?? "");
}

before(async () => {
  if (!existsSync(bundleSrc)) {
    throw new Error("缺少 dist/mediaforge-mcp/bin/mediaforge-mcp.mjs，先跑 pnpm build:mcp");
  }
  outsideDir = await mkdtemp(join(tmpdir(), "mediaforge-bundle-"));
  const binDir = join(outsideDir, "bin");
  const { mkdir } = await import("node:fs/promises");
  await mkdir(binDir, { recursive: true });
  const bundleDst = join(binDir, "mediaforge-mcp.mjs");
  await copyFile(bundleSrc, bundleDst);

  fixture = join(outsideDir, "fixture.png");
  await sharp({ create: { width: 48, height: 48, channels: 3, background: { r: 40, g: 160, b: 200 } } })
    .png()
    .toFile(fixture);

  child = spawn(process.execPath, [bundleDst], {
    cwd: outsideDir,
    env: {
      ...process.env,
      NODE_PATH: join(repoRoot, "node_modules"),
      MEDIAFORGE_STUDIO_DIR: join(outsideDir, "studio"),
    },
  });

  createInterface({ input: child.stdout }).on("line", (line) => {
    const frame = JSON.parse(line) as Record<string, unknown>;
    const id = frame.id as number | undefined;
    if (id === undefined) return;
    pending.get(id)?.(frame);
    pending.delete(id);
  });

  await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "bundle-test", version: "0" } });
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
});

after(async () => {
  if (child && !child.killed) {
    child.kill();
    await new Promise<void>((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) return resolve();
      child.once("exit", () => resolve());
      setTimeout(resolve, 2000);
    });
  }
  if (outsideDir) await rm(outsideDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test("bundle 脱离仓库目录仍能握手并暴露九个工具", async () => {
  const res = await call("tools/list");
  const tools = (res.result as { tools: Array<{ name: string }> }).tools;
  assert.equal(tools.length, 9);
});

test("bundle 的 catalog 内联，脱离仓库也能加载三域", async () => {
  const res = await call("tools/call", { name: "mediaforge_domains", arguments: {} });
  const data = JSON.parse(textOf(res)) as { domains: string[]; stats: Record<string, { loadErrors: number }> };
  assert.deepEqual(data.domains, ["image", "video", "audio"]);
  for (const domain of ["image", "video", "audio"]) {
    assert.equal(data.stats[domain]?.loadErrors, 0, `${domain} catalog 不该有加载错误`);
  }
});

test("bundle 的 run 走真实 LocalImageExecutor，不是 mock", async () => {
  const res = await call("tools/call", {
    name: "mediaforge_run",
    arguments: {
      actionId: "A-008",
      referenceImage: fixture,
      target: "local",
      saveToGallery: false,
      returnInlineImage: false,
    },
  });
  const result = res.result as { isError?: boolean };
  assert.equal(result.isError, undefined, `不该失败：${textOf(res).slice(0, 200)}`);
  const data = JSON.parse(textOf(res)) as { executor: string; ok: boolean };
  assert.equal(data.ok, true);
  assert.equal(data.executor, "local", "必须是真实本地执行器，不能是 mock");
});
