/**
 * 对象存储单测：不联网，用本地 HTTP 服务冒充七牛上传入口。
 * 覆盖：配置装配、对象键规约、上传凭证签名、私有 URL 签名、AssetStore 自动同步。
 */
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { AssetStore } from "../src/assets.ts";
import { loadStorage, QiniuStorage } from "../src/storage.ts";

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

/** 假七牛：收 multipart，把 key 原样回给客户端 */
async function fakeQiniu(): Promise<{ server: Server; host: string; seen: { key?: string; size: number; token?: string }[] }> {
  const seen: { key?: string; size: number; token?: string }[] = [];
  const server = createServer(async (req, res) => {
    const body = await readBody(req);
    const text = body.toString("latin1");
    const key = /name="key"\r\n\r\n([^\r]+)/.exec(text)?.[1];
    const token = /name="token"\r\n\r\n([^\r]+)/.exec(text)?.[1];
    seen.push({ ...(key ? { key } : {}), size: body.length, ...(token ? { token } : {}) });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ key, hash: "FakeEtag" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  return { server, host: `http://127.0.0.1:${port}`, seen };
}

function storageFor(host: string): QiniuStorage {
  return new QiniuStorage({
    accessKey: "AK-test",
    secretKey: "SK-test",
    bucket: "milktea",
    domain: "cdn.example.com",
    prefix: "mf",
    uploadHost: host,
  });
}

test("七牛：对象键按 sha256 前 16 位规约，域名自动补协议", () => {
  const s = storageFor("http://127.0.0.1:1");
  assert.equal(s.domain, "https://cdn.example.com");
  assert.equal(s.keyFor("a".repeat(64), "image/png", "image", new Date("2026-12-02T00:00:00Z")), "mf/image/2026/12/aaaaaaaaaaaaaaaa.png");
  assert.equal(s.keyFor("b".repeat(64), "video/mp4", "video", new Date("2026-01-05T00:00:00Z")), "mf/video/2026/01/bbbbbbbbbbbbbbbb.mp4");
  assert.equal(s.urlFor("mf/image/2026/12/x.png"), "https://cdn.example.com/mf/image/2026/12/x.png");
});

test("七牛：上传凭证是 ak:sign:policy，policy 带 bucket 与 key", () => {
  const s = storageFor("http://127.0.0.1:1");
  const token = s.uploadToken("mf/image/x.png");
  const [ak, sign, policy] = token.split(":");
  assert.equal(ak, "AK-test");
  assert.match(sign, /^[A-Za-z0-9_=-]+$/);
  const decoded = JSON.parse(Buffer.from(policy.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
  assert.equal(decoded.scope, "milktea:mf/image/x.png");
  assert.ok(decoded.deadline > Date.now() / 1000);
});

test("七牛：私有空间地址带 e 与 token 签名", () => {
  const s = new QiniuStorage({
    accessKey: "AK-test",
    secretKey: "SK-test",
    bucket: "milktea",
    domain: "https://cdn.example.com",
    private: true,
  });
  const url = s.urlFor("mf/image/x.png");
  assert.match(url, /^https:\/\/cdn\.example\.com\/mf\/image\/x\.png\?e=\d+&token=AK-test:[A-Za-z0-9_=-]+/);
});

test("七牛：上传走 multipart，返回 key 与 CDN 地址", async () => {
  const { server, host, seen } = await fakeQiniu();
  try {
    const storage = storageFor(host);
    const buffer = Buffer.from("hello-qiniu");
    const result = await storage.upload(buffer, { key: "mf/image/2026/12/abcdef0123456789.png", mime: "image/png" });
    assert.equal(result.key, "mf/image/2026/12/abcdef0123456789.png");
    assert.equal(result.url, "https://cdn.example.com/mf/image/2026/12/abcdef0123456789.png");
    assert.equal(seen.length, 1);
    assert.equal(seen[0]!.key, "mf/image/2026/12/abcdef0123456789.png");
    assert.match(seen[0]!.token ?? "", /^AK-test:/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("七牛：上传失败抛错，但本地条目仍然可用", async () => {
  const server = createServer((_req, res) => {
    res.writeHead(401, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "bad token" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const dir = await mkdtemp(join(tmpdir(), "mf-store-"));
  try {
    const storage = storageFor(`http://127.0.0.1:${port}`);
    const store = new AssetStore(dir, { storage });
    const entry = await store.put(Buffer.from("pixels"), { mime: "image/png", media: "image" });
    assert.equal(entry.oss?.status, "failed");
    assert.match(entry.oss?.error ?? "", /401/);
    assert.equal((await store.get(entry)).toString(), "pixels");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
  }
});

test("AssetStore：图片自动进 OSS，文本与画布不传，去重不重复上传", async () => {
  const { server, host, seen } = await fakeQiniu();
  const dir = await mkdtemp(join(tmpdir(), "mf-store-"));
  try {
    const storage = storageFor(host);
    const store = new AssetStore(dir, { storage });
    const first = await store.put(Buffer.from("image-bytes"), { mime: "image/png", media: "image" });
    assert.equal(first.oss?.status, "ok");
    assert.match(first.oss?.url ?? "", /^https:\/\/cdn\.example\.com\/mf\/image\//);
    assert.equal(seen.length, 1);

    const again = await store.put(Buffer.from("image-bytes"), { mime: "image/png", media: "image", tags: ["dup"] });
    assert.equal(again.id, first.id);
    assert.equal(seen.length, 1, "同一份字节不应重复上传");

    const text = await store.putText("ocr result", { kind: "text", mime: "text/plain" });
    assert.equal(text.oss, undefined);
    const canvas = await store.putText(JSON.stringify({ version: 1 }), { kind: "canvas", mime: "application/json", media: "image" });
    assert.equal(canvas.oss, undefined);

    // 重新打开仓储（模拟重启）后 OSS 记录还在
    const reopened = new AssetStore(dir, { storage });
    const entry = await reopened.find(first.id);
    assert.equal(entry?.oss?.status, "ok");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
  }
});

test("AssetStore：syncRemote 把配置七牛之前的存量图片补传", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mf-store-"));
  try {
    // 先用纯本地模式造两条图片
    const local = new AssetStore(dir);
    const a = await local.put(Buffer.from("old-a"), { mime: "image/jpeg", media: "image", note: "老图 A" });
    const b = await local.put(Buffer.from("old-b"), { mime: "image/webp", media: "image", note: "老图 B" });
    assert.equal(a.oss, undefined);

    const { server, host, seen } = await fakeQiniu();
    try {
      const store = new AssetStore(dir, { storage: storageFor(host) });
      const result = await store.syncRemote(1);
      assert.equal(result.total, 2);
      assert.equal(result.uploaded, 1, "limit=1 只处理一条");
      assert.equal(seen.length, 1);
      const pending = (await store.list()).filter((e) => e.oss?.status !== "ok");
      assert.equal(pending.length, 1);
      const again = await store.syncRemote(10);
      assert.equal(again.uploaded, 1);
      const ids = new Set((await store.list()).map((e) => e.id));
      assert.deepEqual([...ids].sort(), [a.id, b.id].sort());
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("配置：四项齐了才启用；支持 env: 前缀与配置文件回退", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mf-cfg-"));
  const saved = { ...process.env };
  try {
    for (const key of ["QINIU_ACCESS_KEY", "QINIU_SECRET_KEY", "QINIU_BUCKET", "QINIU_DOMAIN", "QINIU_REGION", "QINIU_PREFIX", "QINIU_PRIVATE"]) {
      delete process.env[key];
    }
    const empty = loadStorage(join(dir, "missing.json"));
    assert.equal(empty.storage, undefined);
    assert.equal(empty.status.enabled, false);

    process.env.QINIU_ACCESS_KEY = "AK";
    process.env.QINIU_SECRET_KEY = "SK";
    process.env.QINIU_BUCKET = "bkt";
    process.env.QINIU_DOMAIN = "img.example.com";
    process.env.QINIU_REGION = "z2";
    const fromEnv = loadStorage();
    assert.equal(fromEnv.status.enabled, true);
    assert.equal(fromEnv.status.source, "env");
    assert.equal(fromEnv.storage?.uploadHost, "https://upload-z2.qiniup.com");

    for (const key of ["QINIU_ACCESS_KEY", "QINIU_SECRET_KEY", "QINIU_BUCKET", "QINIU_DOMAIN", "QINIU_REGION"]) delete process.env[key];
    const path = join(dir, "milktea.config.json");
    await writeFile(
      path,
      JSON.stringify({
        executors: [{ type: "mock" }],
        storage: { provider: "qiniu", accessKey: "AK2", secretKey: "env:QINIU_TEST_SK", bucket: "bkt2", domain: "https://img2.example.com" },
      }),
      "utf8",
    );
    process.env.QINIU_TEST_SK = "SK2";
    const fromFile = loadStorage(path);
    assert.equal(fromFile.status.enabled, true);
    assert.equal(fromFile.status.source, path);
    assert.equal(fromFile.storage?.bucket, "bkt2");
  } finally {
    process.env = saved;
    await rm(dir, { recursive: true, force: true });
  }
});
