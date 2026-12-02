/**
 * adapter-mcp 冒烟测试：真起一个 stdio 子进程，按 JSON-RPC 帧对话。
 *
 * 覆盖的重点不是编排逻辑（那在 gateway 测过），而是 MCP 这一层特有的东西：
 *   - initialize 协议协商与能力声明
 *   - tools/list 的工具数量与必需字段
 *   - run 的输出载体（image content + resource_link，不是一大坨 base64 文本）
 *   - resources/list 与 resources/read 的 URI 约定
 *   - 错误码：未知方法 -32601 / 未知工具 -32602 / 资源不存在 -32002
 *   - 串行队列：响应不乱序
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import sharp from "sharp";

const here = dirname(fileURLToPath(import.meta.url));
const serverPath = join(here, "..", "src", "server.ts");
const repoRoot = join(here, "..", "..", "..");

interface Frame {
  jsonrpc: "2.0";
  id: number | null;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
}

let child: ChildProcessWithoutNullStreams;
let workDir: string;
let fixture: string;
let nextId = 1;
const pending = new Map<number, (frame: Frame) => void>();
/** 记录响应到达顺序，用来验证串行队列 */
const arrival: number[] = [];

function call(method: string, params?: Record<string, unknown>): Promise<Frame> {
  const id = nextId++;
  const frame: Record<string, unknown> = { jsonrpc: "2.0", id, method };
  if (params) frame.params = params;
  const promise = new Promise<Frame>((resolve) => pending.set(id, resolve));
  child.stdin.write(`${JSON.stringify(frame)}\n`);
  return promise;
}

function notify(method: string, params?: Record<string, unknown>): void {
  const frame: Record<string, unknown> = { jsonrpc: "2.0", method };
  if (params) frame.params = params;
  child.stdin.write(`${JSON.stringify(frame)}\n`);
}

async function tool(name: string, args: Record<string, unknown> = {}): Promise<{ content: Array<Record<string, unknown>>; isError?: boolean }> {
  const res = await call("tools/call", { name, arguments: args });
  assert.ok(res.result, `工具 ${name} 应该返回 result，实际拿到 error: ${res.error?.message}`);
  return res.result as { content: Array<Record<string, unknown>>; isError?: boolean };
}

/** 从工具结果里取一份 JSON 文本块 */
function jsonOf(out: { content: Array<Record<string, unknown>> }): Record<string, unknown> {
  const block = out.content.find((c) => c.type === "text");
  assert.ok(block, "工具结果里应该有 text 块");
  return JSON.parse(String(block.text)) as Record<string, unknown>;
}

before(async () => {
  workDir = await mkdtemp(join(tmpdir(), "milktea-mcp-"));
  fixture = join(workDir, "fixture.png");
  await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 200, g: 120, b: 80 } } })
    .png()
    .toFile(fixture);

  child = spawn(process.execPath, [serverPath], {
    cwd: repoRoot,
    env: { ...process.env, MILKTEA_STUDIO_DIR: join(workDir, "studio") },
  });

  createInterface({ input: child.stdout }).on("line", (line) => {
    const frame = JSON.parse(line) as Frame;
    if (frame.id === null || frame.id === undefined) return;
    arrival.push(frame.id);
    const resolve = pending.get(frame.id);
    if (resolve) {
      pending.delete(frame.id);
      resolve(frame);
    }
  });

  await call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "adapter-mcp-test", version: "0" },
  });
  notify("notifications/initialized");
});

after(async () => {
  child?.kill();
  if (workDir) await rm(workDir, { recursive: true, force: true });
});

test("initialize 协商协议版本并声明 tools + resources", async () => {
  const res = await call("initialize", { protocolVersion: "2025-06-18", capabilities: {} });
  const result = res.result as { protocolVersion: string; capabilities: Record<string, unknown>; serverInfo: { name: string } };
  assert.equal(result.protocolVersion, "2025-06-18");
  assert.equal(result.serverInfo.name, "MilkTea");
  assert.ok("tools" in result.capabilities, "应该声明 tools 能力");
  assert.ok("resources" in result.capabilities, "应该声明 resources 能力");
});

test("不支持的协议版本回退到最新支持版本", async () => {
  const res = await call("initialize", { protocolVersion: "1999-01-01", capabilities: {} });
  const result = res.result as { protocolVersion: string };
  assert.equal(result.protocolVersion, "2025-06-18");
});

test("ping 返回空结果", async () => {
  const res = await call("ping");
  assert.deepEqual(res.result, {});
});

test("tools/list 暴露九个工具且每个都有 inputSchema", async () => {
  const res = await call("tools/list");
  const tools = (res.result as { tools: Array<{ name: string; description: string; inputSchema: Record<string, unknown> }> }).tools;
  const names = tools.map((t) => t.name);
  assert.deepEqual(names.sort(), [
    "milktea_capabilities",
    "milktea_compose",
    "milktea_domains",
    "milktea_gallery",
    "milktea_ops",
    "milktea_run",
    "milktea_search",
    "milktea_snapshot",
    "milktea_timeline",
  ].sort());
  for (const t of tools) {
    assert.ok(t.description.length > 0, `${t.name} 缺少 description`);
    assert.equal(t.inputSchema.type, "object", `${t.name} 的 inputSchema 应该是 object`);
  }
});

test("compose 编译预设包，缺参考图时给出 REFERENCE_REQUIRED", async () => {
  const ok = jsonOf(await tool("milktea_compose", { bundleId: "B-01", referenceImage: fixture, customPrompt: "手里握着奶茶" }));
  assert.equal(ok.ok, true);
  assert.equal((ok.payload as { domain: string }).domain, "image");

  const bad = await tool("milktea_compose", { bundleId: "B-01" });
  const errors = (jsonOf(bad).errors ?? []) as Array<{ code: string }>;
  assert.ok(errors.some((e) => e.code === "REFERENCE_REQUIRED"), "缺参考图应该报 REFERENCE_REQUIRED");
});

test("search 能把自然语言路由到视频域", async () => {
  const out = await tool("milktea_search", { query: "把照片做成动漫风的竖屏短视频" });
  const hits = JSON.parse(String(out.content[0].text)) as Array<{ domain: string; suggestion: { actionId: string } }>;
  assert.ok(hits.length > 0, "应该至少有一条候选");
  assert.equal(hits[0].domain, "video");
  assert.ok(hits[0].suggestion.actionId.startsWith("VA-"), "应该命中视频动作编号");
});

test("run 输出 image content 与 resource_link，而不是把 base64 塞进文本", async () => {
  const out = await tool("milktea_run", {
    actionId: "A-008",
    referenceImage: fixture,
    target: "local",
  });
  assert.equal(out.isError, undefined, "压缩应该成功");

  const images = out.content.filter((c) => c.type === "image");
  assert.equal(images.length, 1, "应该返回一个 image content 块");
  assert.match(String(images[0].mimeType), /^image\/(png|jpeg)$/, "image content 应该带正确的 mimeType");
  assert.ok(String(images[0].data).length > 0, "image content 应该带 data");

  const links = out.content.filter((c) => c.type === "resource_link");
  assert.equal(links.length, 1, "落库后应该返回一个 resource_link");
  assert.match(String(links[0].uri), /^milktea:\/\/gallery\/[0-9a-f]+$/, "resource_link 的 URI 应该指向画廊");

  const summary = out.content.find((c) => c.type === "text")!;
  assert.ok(String(summary.text).length < 4000, `摘要不该把图片二进制带进来，实际 ${String(summary.text).length} 字符`);
  assert.ok(!String(summary.text).includes(String(images[0].data).slice(0, 40)), "摘要里不能出现 base64 片段");

  const meta = JSON.parse(String(summary.text)) as { gallery: Array<{ id: string }>; latencyMs: number };
  assert.equal(meta.gallery.length, 1);
  assert.ok(meta.latencyMs >= 0);
});

test("returnInlineImage=false 时只给链接不给图", async () => {
  const out = await tool("milktea_run", {
    actionId: "A-008",
    referenceImage: fixture,
    target: "local",
    returnInlineImage: false,
  });
  assert.equal(out.content.filter((c) => c.type === "image").length, 0, "不该返回 image content");
  assert.equal(out.content.filter((c) => c.type === "resource_link").length, 1, "仍应返回 resource_link");
});

test("gallery 能列出产物，stats 里有 providers", async () => {
  const out = await tool("milktea_gallery", { limit: 5 });
  const body = jsonOf(out);
  assert.ok((body.count as number) >= 1, "run 的产物应该入库");
  const entries = body.entries as Array<{ tags?: string[] }>;
  assert.ok(entries.every((e) => (e.tags ?? []).includes("mcp")), "入库条目应带 mcp 标签");
  const stats = body.stats as { providers: number };
  // 不写死数量：provider 会随执行目标增减，这里只校验 stats 与能力表一致
  const capsBody = jsonOf(await tool("milktea_capabilities", {}));
  const expected = (capsBody.providers as unknown[]).length;
  assert.equal(stats.providers, expected, "stats 的 provider 数应与能力表一致");
});

test("resources/list 把画廊条目暴露成资源，resources/read 能读回二进制", async () => {
  const list = await call("resources/list");
  const resources = (list.result as { resources: Array<{ uri: string; mimeType: string }> }).resources;
  assert.ok(resources.length >= 1, "画廊非空，资源列表不该为空");
  assert.match(resources[0].uri, /^milktea:\/\/gallery\//);
  assert.match(resources[0].mimeType, /^image\/(png|jpeg)$/, "资源 mime 应该来自画廊条目");

  const read = await call("resources/read", { uri: resources[0].uri });
  const contents = (read.result as { contents: Array<{ uri: string; mimeType: string; blob?: string; text?: string }> }).contents;
  assert.equal(contents.length, 1);
  assert.equal(contents[0].uri, resources[0].uri);
  assert.ok(contents[0].blob, "图片资源应该以 blob 返回");
  assert.equal(contents[0].mimeType, resources[0].mimeType);
});

test("读不存在的资源返回 -32002", async () => {
  const res = await call("resources/read", { uri: "milktea://gallery/deadbeef" });
  assert.equal(res.error?.code, -32002);
});

test("未知方法与未知工具走协议级错误码", async () => {
  const method = await call("resources/frobnicate");
  assert.equal(method.error?.code, -32601);

  const unknown = await call("tools/call", { name: "milktea_nope", arguments: {} });
  assert.equal(unknown.error?.code, -32602);
});

test("工具级失败用 isError，而不是 JSON-RPC error", async () => {
  const out = await tool("milktea_ops", { assetId: "not-a-real-asset", undo: true });
  assert.equal(out.isError, true);
  assert.ok(String(out.content[0].text).includes("画廊里没有"), "应该说明资产不存在");
});

test("capabilities 能判断目标是否支持序列", async () => {
  const good = jsonOf(await tool("milktea_capabilities", { target: "comfyui", domain: "video", needsSequence: true }));
  assert.equal(good.ok, true);
  assert.equal((good.provider as { id: string }).id, "comfyui");

  const bad = jsonOf(await tool("milktea_capabilities", { target: "nope", domain: "video" }));
  assert.equal(bad.ok, false);
  assert.ok((bad.issues as Array<{ code: string }>).some((i) => i.code === "CAPABILITY_MISSING"));
});

test("timeline 编译帧计划并校验目标能力", async () => {
  const timeline = {
    id: "tl-smoke",
    fps: 24,
    durationSec: 4,
    shots: [{ actionId: "VA-002", startSec: 0, durationSec: 4, target: "comfyui" }],
  };
  const out = jsonOf(await tool("milktea_timeline", { timeline }));
  assert.equal(out.ok, true, `帧计划应该通过，问题: ${JSON.stringify(out.capabilityIssues)}`);
  assert.ok(Array.isArray(out.frames) || Array.isArray(out.errors), "应该返回帧计划结构");

  const broken = jsonOf(
    await tool("milktea_timeline", { timeline: { ...timeline, shots: [{ actionId: "VA-002", startSec: 0, durationSec: 4, target: "nope" }] } }),
  );
  assert.equal(broken.ok, false, "未知执行目标应该被能力表拦下");
});

test("snapshot 保存后能在列表里查到", async () => {
  const saved = jsonOf(await tool("milktea_snapshot", { action: "save", label: "冒烟快照" }));
  assert.ok((saved.entry as { id: string }).id, "应该返回快照条目");
  const list = jsonOf(await tool("milktea_snapshot", { action: "list" }));
  const snapshots = list.snapshots as Array<{ id: string }>;
  assert.ok(snapshots.length >= 1, "快照列表应该包含刚保存的条目");
});

test("请求串行处理：先发的 run 一定先回，不会因为异步被执行插队", async () => {
  arrival.length = 0;
  const runId = nextId;
  await Promise.all([
    tool("milktea_run", { actionId: "A-008", referenceImage: fixture, target: "local", saveToGallery: false }),
    tool("milktea_domains"),
    tool("milktea_gallery", { limit: 1 }),
  ]);
  assert.deepEqual(arrival.slice(0, 3), [runId, runId + 1, runId + 2], "三个响应应按请求顺序到达");
});

test("search 空 query 报工具级错误，不再静默返回空数组", async () => {
  const out = await tool("milktea_search", { query: "   " });
  assert.equal(out.isError, true);
  assert.ok(String(out.content[0].text).includes("query 不能为空"));
});

test("ops 与 timeline 的 inputSchema 展开到字段级", async () => {
  const res = await call("tools/list");
  const tools = (res.result as { tools: Array<{ name: string; inputSchema: Record<string, any> }> }).tools;
  const ops = tools.find((t) => t.name === "milktea_ops")!.inputSchema.properties.ops;
  const opEnum = ops.items.properties.op.enum as string[];
  assert.deepEqual(opEnum.slice().sort(), ["composite", "crop", "grade", "remove", "resize", "text"]);

  const timeline = tools.find((t) => t.name === "milktea_timeline")!.inputSchema.properties.timeline;
  assert.ok((timeline.required as string[]).includes("shots"));
  assert.ok(timeline.properties.shots.items.properties.actionId, "shots 应展开到 actionId");
});

test("initialize instructions 覆盖全部九个工具", async () => {
  const res = await call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "instructions-check", version: "0" },
  });
  const instructions = String(res.result?.instructions ?? "");
  for (const name of [
    "milktea_domains", "milktea_search", "milktea_compose", "milktea_run",
    "milktea_gallery", "milktea_ops", "milktea_timeline", "milktea_snapshot", "milktea_capabilities",
  ]) {
    assert.ok(instructions.includes(name), `instructions 应提到 ${name}`);
  }
  assert.ok(!("logging" in (res.result?.capabilities ?? {})), "未实现的 logging 能力不应声明");
});

test("maxInlineBytes 超限时降级为链接并给出 warning", async () => {
  const out = await tool("milktea_run", {
    actionId: "A-008", referenceImage: fixture, target: "local", saveToGallery: false, maxInlineBytes: 1,
  });
  assert.equal(out.content.filter((c) => c.type === "image").length, 0, "超限不应内联图片");
  const warnings = (jsonOf(out).warnings ?? []) as string[];
  assert.ok(warnings.some((w) => w.includes("内联上限")), "应说明降级原因");
});
