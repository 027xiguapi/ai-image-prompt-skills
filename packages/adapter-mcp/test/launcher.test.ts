/**
 * 启动器测试：验证「客户端从任意 cwd 拉起 stdio MCP」这条真实路径。
 *
 * 覆盖三件事：
 *   1. bin 入口能从与仓库无关的目录启动，并把 cwd 对齐回仓库根；
 *   2. 相对路径的参考图能按仓库根兜底解析（客户端传相对路径也不炸）；
 *   3. stdout 只有 JSON-RPC 帧，日志不污染协议流。
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtemp, rm, copyFile, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import sharp from "sharp";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..", "..");
const launcher = join(repoRoot, "packages", "adapter-mcp", "bin", "mediaforge-mcp.mjs");

let child: ChildProcessWithoutNullStreams;
let outsideCwd: string;
/** 仓库内的临时参考图，用「相对仓库根」的写法传进来 */
let relFixture: string;
let relFixturePath: string;
let externalFixture: string;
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

before(async () => {
  // 刻意选一个和仓库毫无关系的 cwd
  outsideCwd = await mkdtemp(join(tmpdir(), "mediaforge-outside-"));
  externalFixture = join(outsideCwd, "outside.png");
  await sharp({ create: { width: 48, height: 48, channels: 3, background: { r: 40, g: 160, b: 200 } } })
    .png()
    .toFile(externalFixture);

  relFixture = join("packages", "adapter-mcp", "test", ".tmp-launcher-fixture.png");
  relFixturePath = join(repoRoot, relFixture);
  await copyFile(externalFixture, relFixturePath);

  child = spawn(process.execPath, [launcher], {
    cwd: outsideCwd,
    env: { ...process.env, MEDIAFORGE_STUDIO_DIR: join(outsideCwd, "studio") },
  });

  createInterface({ input: child.stdout }).on("line", (line) => {
    // 每一行都必须是合法 JSON-RPC 帧，任何日志混进来都会在这里炸
    const frame = JSON.parse(line) as Record<string, unknown>;
    const id = frame.id as number | undefined;
    if (id === undefined) return;
    pending.get(id)?.(frame);
    pending.delete(id);
  });

  await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "launcher-test", version: "0" } });
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
});

after(async () => {
  child?.kill();
  await rm(relFixturePath, { force: true });
  if (outsideCwd) await rm(outsideCwd, { recursive: true, force: true });
});

test("--version 能直接打印版本，不进入 stdio 循环", async () => {
  const out = await new Promise<string>((resolve, reject) => {
    const p = spawn(process.execPath, [launcher, "--version"], { cwd: outsideCwd });
    let buf = "";
    p.stdout.on("data", (d) => (buf += String(d)));
    p.on("error", reject);
    p.on("close", () => resolve(buf.trim()));
  });
  assert.equal(out, "0.4.0");
});

test("从仓库外的 cwd 启动，仍能看到九个工具", async () => {
  const res = await call("tools/list");
  const tools = (res.result as { tools: Array<{ name: string }> }).tools;
  assert.equal(tools.length, 9, "应该暴露九个工具");
});

test("相对仓库根的参考图路径能被兜底解析", async () => {
  const res = await call("tools/call", {
    name: "mediaforge_run",
    arguments: {
      actionId: "A-008",
      referenceImage: relFixture,
      target: "local",
      saveToGallery: false,
    },
  });
  const result = res.result as { content: Array<Record<string, unknown>>; isError?: boolean };
  assert.equal(result.isError, undefined, `不该失败：${JSON.stringify(result.content?.[0]?.text ?? result)}`);

  const images = result.content.filter((c) => c.type === "image");
  assert.equal(images.length, 1, "应该返回图片内容");

  const summary = JSON.parse(String(result.content.find((c) => c.type === "text")!.text)) as Record<string, unknown>;
  assert.equal(summary.ok, true);
  assert.equal(summary.executor, "local");
});

test("客户端 cwd 下的绝对路径同样可用", async () => {
  const res = await call("tools/call", {
    name: "mediaforge_run",
    arguments: { actionId: "A-008", referenceImage: externalFixture, target: "local", saveToGallery: false },
  });
  const result = res.result as { content: Array<Record<string, unknown>>; isError?: boolean };
  assert.equal(result.isError, undefined, "绝对路径应该直接命中");
  assert.equal(result.content.filter((c) => c.type === "image").length, 1);
});

test("package.json 的 bin 指向 bin/mediaforge-mcp.mjs", async () => {
  const raw = await readFile(join(repoRoot, "packages", "adapter-mcp", "package.json"), "utf8");
  const pkg = JSON.parse(raw) as { bin: Record<string, string> };
  assert.equal(pkg.bin["mediaforge-mcp"], "./bin/mediaforge-mcp.mjs");
  assert.ok(existsSync(join(repoRoot, "packages", "adapter-mcp", pkg.bin["mediaforge-mcp"])), "bin 文件应存在");
});
