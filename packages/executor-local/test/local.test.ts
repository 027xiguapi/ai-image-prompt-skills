/**
 * 本地图像工具执行器测试：不联网、不依赖模型，纯文件断言。
 * 跑法：node --test packages/executor-local/test/local.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import type { ModelPayload } from "@mediaforge/kernel";
import { LocalImageExecutor, clampQuality, normalizeFormat } from "../src/index.ts";

const FIXTURE_DIR = join(import.meta.dirname, "../../../out/fixtures");
mkdirSync(FIXTURE_DIR, { recursive: true });

const executor = new LocalImageExecutor();

function payload(target: string, params: Record<string, unknown>, referenceImage?: string): ModelPayload {
  return {
    domain: "image",
    target,
    positive: "",
    negative: "",
    params: { ...params },
    assets: referenceImage ? { referenceImage } : {},
    warnings: [],
    meta: {},
  } as ModelPayload;
}

async function makePhoto(): Promise<string> {
  const file = join(FIXTURE_DIR, "photo.png");
  const svg = `<svg width="400" height="400" xmlns="http://www.w3.org/2000/svg">
    <rect width="400" height="400" fill="#ffffff"/>
    <circle cx="200" cy="190" r="120" fill="#e8a13a"/>
  </svg>`;
  await sharp(Buffer.from(svg)).png().toFile(file);
  return file;
}

test("质量值被夹到 1-100", () => {
  assert.equal(clampQuality(0), 1);
  assert.equal(clampQuality(150), 100);
  assert.equal(clampQuality("72"), 72);
  assert.equal(clampQuality(undefined, 80), 80);
});

test("格式名归一化：jpg → jpeg，未知回落", () => {
  assert.equal(normalizeFormat("JPG"), "jpeg");
  assert.equal(normalizeFormat(".WEBP"), "webp");
  assert.equal(normalizeFormat("bmp", "png"), "png");
});

test("压缩后体积明显变小，尺寸不变", async () => {
  const source = await makePhoto();
  const before = statSync(source).size;
  const result = await executor.execute(payload("local", { task: "compress", quality: 45, format: "webp" }, source));
  const asset = result.assets[0];
  assert.equal(asset.mime, "image/webp");
  const buffer = Buffer.from(asset.b64!, "base64");
  assert.ok(buffer.length < before, `压缩后应更小: ${buffer.length} vs ${before}`);
  const meta = await sharp(buffer).metadata();
  assert.equal(meta.width, 400);
  assert.equal(meta.height, 400);
});

test("改尺寸按 spec 宽高出图", async () => {
  const source = await makePhoto();
  const result = await executor.execute(
    payload("local", { task: "resize", width: 300, height: 400, format: "png" }, source),
  );
  const meta = await sharp(Buffer.from(result.assets[0].b64!, "base64")).metadata();
  assert.equal(meta.width, 300);
  assert.equal(meta.height, 400);
});

test("转格式输出对应 mime", async () => {
  const source = await makePhoto();
  const result = await executor.execute(payload("local", { task: "format", format: "avif", quality: 60 }, source));
  assert.equal(result.assets[0].mime, "image/avif");
  const meta = await sharp(Buffer.from(result.assets[0].b64!, "base64")).metadata();
  assert.equal(meta.format, "heif");
});

test("放大按倍数放大尺寸", async () => {
  const source = await makePhoto();
  const result = await executor.execute(payload("local", { task: "upscale", scale: 2, format: "png", quality: 90 }, source));
  const meta = await sharp(Buffer.from(result.assets[0].b64!, "base64")).metadata();
  assert.equal(meta.width, 800);
  assert.equal(meta.height, 800);
  assert.equal((result.raw as { scale?: number }).scale, 2);
});

test("纯色背景抠图把角落变透明", async () => {
  const source = await makePhoto();
  const result = await executor.execute(payload("local", { task: "cutout", tolerance: 32 }, source));
  const buffer = Buffer.from(result.assets[0].b64!, "base64");
  const { data, info } = await sharp(buffer).raw().toBuffer({ resolveWithObject: true });
  const alphaOf = (x: number, y: number) => data[(y * info.width + x) * info.channels + 3];
  assert.equal(alphaOf(2, 2), 0, "左上角应被抠掉");
  assert.equal(alphaOf(info.width - 3, info.height - 3), 0, "右下角应被抠掉");
  assert.equal(alphaOf(Math.floor(info.width / 2), Math.floor(info.height / 2)), 255, "圆心应保留");
  assert.equal((result.raw as { method?: string }).method, "flood-fill");
});

test("缺源图报 NO_ASSET", async () => {
  await assert.rejects(
    () => executor.execute(payload("local", { task: "compress" })),
    (e: { code?: string }) => e.code === "NO_ASSET",
  );
});

test("未知 task 报 BAD_CONFIG", async () => {
  const source = await makePhoto();
  await assert.rejects(
    () => executor.execute(payload("local", { task: "vanish" }, source)),
    (e: { code?: string }) => e.code === "BAD_CONFIG",
  );
});

test("只接受 image 域的 local 目标", () => {
  assert.equal(executor.accepts("image", "local"), true);
  assert.equal(executor.accepts("video", "local"), false);
  assert.equal(executor.accepts("image", "seedance"), false);
});

test("原子编辑：crop + resize + text 依次生效", async () => {
  const source = await makePhoto();
  const result = await executor.execute(
    payload(
      "local",
      {
        task: "ops",
        ops: [
          { op: "crop", x: 50, y: 50, width: 300, height: 300 },
          { op: "resize", width: 120, height: 120 },
          { op: "text", text: "MF", x: 8, y: 8, size: 20, color: "#ffffff" },
        ],
      },
      source,
    ),
  );
  const buffer = Buffer.from(result.assets[0].b64!, "base64");
  const meta = await sharp(buffer).metadata();
  assert.equal(meta.width, 120);
  assert.equal(meta.height, 120);
  assert.deepEqual((result.raw as { ops: string[] }).ops, ["crop", "resize", "text"]);
  const { info } = await sharp(buffer).raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.channels, 4, "始终输出 RGBA，便于后续合成");
});

test("原子编辑：非法操作直接拒绝", async () => {
  const source = await makePhoto();
  await assert.rejects(
    () => executor.execute(payload("local", { task: "ops", ops: [{ op: "crop", x: -5, y: 0, width: 10, height: 10 }] }, source)),
    (e: { code?: string }) => e.code === "BAD_CONFIG",
  );
  await assert.rejects(
    () => executor.execute(payload("local", { task: "ops", ops: [] }, source)),
    (e: { code?: string }) => e.code === "BAD_CONFIG",
  );
});

test("源图可以是 data URL 之外的本地相对路径", async () => {
  const source = await makePhoto();
  const relative = source.replace(/\\/g, "/").replace(`${process.cwd().replace(/\\/g, "/")}/`, "");
  const result = await executor.execute(payload("local", { task: "compress", quality: 70, format: "jpeg" }, relative));
  assert.equal(result.assets[0].mime, "image/jpeg");
  assert.equal(readFileSync(source).length > 0, true);
});
