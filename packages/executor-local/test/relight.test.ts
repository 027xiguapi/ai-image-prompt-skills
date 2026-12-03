/**
 * 本机近似换光测试：只断言方向、尺寸与格式，不承诺面部光型。
 * 跑法：node --test packages/executor-local/test/relight.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { probeImageSize, relightImage } from "../src/index.ts";

async function grey(width = 200, height = 160): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: "#808080" } }).png().toBuffer();
}

async function raw(buffer: Buffer): Promise<{ data: Buffer; width: number; height: number; channels: number }> {
  const { data, info } = await sharp(buffer).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: info.channels };
}

/** 取一块矩形区域的平均亮度 */
function average(
  img: { data: Buffer; width: number; channels: number },
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): { r: number; g: number; b: number; luma: number } {
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * img.width + x) * img.channels;
      r += img.data[i];
      g += img.data[i + 1];
      b += img.data[i + 2];
      n++;
    }
  }
  r /= n;
  g /= n;
  b /= n;
  return { r, g, b, luma: 0.2126 * r + 0.7152 * g + 0.0722 * b };
}

test("probeImageSize 读取宽高", async () => {
  const size = await probeImageSize(await grey(320, 240));
  assert.deepEqual(size, { width: 320, height: 240 });
});

test("relightImage 保持尺寸，并在左上光源下形成方向明暗", async () => {
  const out = await relightImage(await grey(), {
    light: { x: 0.08, y: 0.08, shape: "linear" },
    intensity: 0.85,
    warmth: 0,
  });
  assert.equal(out.mime, "image/png");
  assert.equal(out.width, 200);
  assert.equal(out.height, 160);

  const img = await raw(out.buffer);
  const lit = average(img, 8, 8, 48, 40);
  const shadow = average(img, img.width - 48, img.height - 40, img.width - 8, img.height - 8);
  assert.ok(lit.luma > shadow.luma + 12, `受光侧应明显更亮：${lit.luma.toFixed(1)} vs ${shadow.luma.toFixed(1)}`);
});

test("relightImage 暖调提高红蓝比，冷调降低", async () => {
  const warm = await relightImage(await grey(), {
    light: { x: 0.2, y: 0.2, shape: "linear" },
    intensity: 0.5,
    warmth: 0.8,
  });
  const cool = await relightImage(await grey(), {
    light: { x: 0.2, y: 0.2, shape: "linear" },
    intensity: 0.5,
    warmth: -0.8,
  });
  const warmImg = await raw(warm.buffer);
  const coolImg = await raw(cool.buffer);
  const warmAvg = average(warmImg, 20, 20, 180, 140);
  const coolAvg = average(coolImg, 20, 20, 180, 140);
  assert.ok(warmAvg.r - warmAvg.b > coolAvg.r - coolAvg.b + 4, "暖调的红蓝差应更大");
});

test("背光与中心光形状不改变尺寸", async () => {
  for (const shape of ["backlight", "center"] as const) {
    const out = await relightImage(await grey(120, 90), {
      light: { x: 0.5, y: 0.5, shape },
      intensity: 0.6,
      warmth: 0.2,
    });
    assert.equal(out.width, 120);
    assert.equal(out.height, 90);
  }
});
