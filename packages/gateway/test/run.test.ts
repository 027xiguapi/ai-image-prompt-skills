/**
 * 执行测试：node --test packages/gateway/test/run.test.ts
 *
 * 用本地假服务验证请求路径、请求体与三域响应解析，不联网、不花钱。
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { createGateway } from "../src/index.ts";
import { buildExecutors, ExecutorRouter, HttpExecutor, MockExecutor } from "@mediaforge/kernel";

const gw = createGateway();

interface Captured {
  path: string;
  body: Record<string, unknown>;
}

async function withServer(
  reply: (cap: Captured) => unknown,
  fn: (baseUrl: string, captured: Captured[]) => Promise<void>,
): Promise<void> {
  const captured: Captured[] = [];
  const server: Server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Record<string, unknown>;
    const cap = { path: req.url ?? "/", body };
    captured.push(cap);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(reply(cap)));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  try {
    await fn(`http://127.0.0.1:${port}`, captured);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test("图片：mock 执行器跑通全链路", async () => {
  const r = await gw.run(
    { actionId: "A-001", styleIds: ["S-012"], specId: "SP-01" },
    { executors: [new MockExecutor()] },
  );
  assert.equal(r.ok, true);
  assert.equal(r.domain, "image");
  assert.equal(r.executorId, "mock");
  const assets = (r.execution as { assets: Array<{ media: string; svg?: string }> }).assets;
  assert.equal(assets.length, 1);
  assert.equal(assets[0].media, "image");
  assert.ok(assets[0].svg?.includes("<svg"));
});

test("视频：mock 结果标记为视频媒体", async () => {
  const r = await gw.run(
    { bundleId: "VB-02", firstFrame: "https://x/f.png" },
    { executors: [new MockExecutor()] },
  );
  assert.equal(r.ok, true);
  assert.equal(r.domain, "video");
  const assets = (r.execution as { assets: Array<{ media: string }> }).assets;
  assert.equal(assets[0].media, "video");
});

test("音频：mock 结果标记为音频媒体", async () => {
  const r = await gw.run({ bundleId: "AB-01" }, { executors: [new MockExecutor()] });
  assert.equal(r.ok, true);
  assert.equal(r.domain, "audio");
  const assets = (r.execution as { assets: Array<{ media: string }> }).assets;
  assert.equal(assets[0].media, "audio");
});

test("没有能承载的执行器时明确报 NO_EXECUTOR", async () => {
  const r = await gw.run({ actionId: "A-001" }, { executors: [] });
  assert.equal(r.ok, false);
  assert.equal(r.error?.code, "NO_EXECUTOR");
});

test("编排失败不会进入执行阶段", async () => {
  let called = false;
  const r = await gw.run(
    { actionId: "A-002" },
    {
      executors: [
        {
          id: "spy",
          accepts: () => {
            called = true;
            return true;
          },
          execute: async () => {
            called = true;
            return { executor: "spy", assets: [], latencyMs: 0 };
          },
        },
      ],
    },
  );
  assert.equal(r.ok, false);
  assert.equal(r.stage, "compose");
  assert.equal(called, false);
});

test("openai-images：无参考图走 generations", async () => {
  await withServer(
    () => ({ data: [{ b64_json: Buffer.from("fake-png").toString("base64") }] }),
    async (baseUrl, captured) => {
      const executors = [new HttpExecutor({ id: "oa", baseUrl, apiKey: "k", targets: ["dsh-images"], model: "img-1" })];
      const r = await gw.run({ actionId: "A-001", styleIds: ["S-012"], specId: "SP-01" }, { executors });
      assert.equal(r.ok, true);
      assert.equal(captured.length, 1);
      assert.equal(captured[0].path, "/images/generations");
      assert.equal(captured[0].body.size, "1024x1024");
      assert.ok(String(captured[0].body.prompt).includes("storybook"));
      const assets = (r.execution as { assets: Array<{ b64?: string }> }).assets;
      assert.ok(assets[0].b64);
    },
  );
});

test("openai-images：带参考图走 edits", async () => {
  await withServer(
    () => ({ data: [{ url: "https://cdn/x.png" }] }),
    async (baseUrl, captured) => {
      const executors = [new HttpExecutor({ id: "oa", baseUrl, targets: ["dsh-images"] })];
      const r = await gw.run(
        { actionId: "A-002", styleIds: ["S-012"], referenceImage: "https://x/me.jpg" },
        { executors },
      );
      assert.equal(r.ok, true);
      assert.equal(captured[0].path, "/images/edits");
      assert.equal(captured[0].body.image, "https://x/me.jpg");
    },
  );
});

test("generic 执行器：解析视频字段并标记媒体类型", async () => {
  await withServer(
    () => ({ videos: ["https://cdn/v.mp4"] }),
    async (baseUrl) => {
      const executors = [new HttpExecutor({ id: "gen", baseUrl, flavor: "generic", targets: ["seedance"] })];
      const r = await gw.run({ bundleId: "VB-02", firstFrame: "https://x/f.png" }, { executors });
      assert.equal(r.ok, true);
      assert.equal(r.domain, "video");
      const assets = (r.execution as { assets: Array<{ media: string; url?: string }> }).assets;
      assert.equal(assets[0].media, "video");
      assert.equal(assets[0].url, "https://cdn/v.mp4");
    },
  );
});

test("配置里的 env: 缺失时报告 MISSING_SECRET", () => {
  const { errors } = buildExecutors({
    executors: [{ type: "http", baseUrl: "https://api.example.com", apiKey: "env:mediaforge_NOT_SET_VAR" }],
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /MISSING_SECRET/);
});

test("路由优先选第一个能承载的执行器", () => {
  const mock = new MockExecutor();
  const http = new HttpExecutor({ id: "http-img", baseUrl: "https://x", media: ["image"] });
  const router = new ExecutorRouter([mock, http]);
  assert.equal(router.pick("image", "dsh-images")?.id, "http-img");
  assert.equal(router.pick("video", "seedance")?.id, "mock");
});
