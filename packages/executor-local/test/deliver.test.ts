import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { deliver } from "../src/index.ts";
import type { LayerDoc } from "@milktea/kernel";
import { readPsd } from "ag-psd";

async function solidPng(width: number, height: number, color: { r: number; g: number; b: number; alpha: number }): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 4, background: color } }).png().toBuffer();
}

function doc(): LayerDoc {
  return {
    version: 1,
    id: "test-design",
    name: "测试交付",
    width: 100,
    height: 80,
    background: "#ffffff",
    layers: [
      {
        id: "bg",
        role: "background",
        name: "背景",
        kind: "image",
        visible: true,
        opacity: 1,
        z: 0,
        bounds: { x: 0, y: 0, width: 100, height: 80 },
      },
      {
        id: "subject",
        role: "subject",
        name: "主体",
        kind: "image",
        visible: true,
        opacity: 1,
        z: 1,
        bounds: { x: 20, y: 10, width: 30, height: 30 },
      },
      {
        id: "caption",
        role: "text",
        name: "标题",
        kind: "text",
        visible: true,
        opacity: 1,
        z: 2,
        bounds: { x: 10, y: 50, width: 80, height: 20 },
        text: { content: "MilkTea", fontFamily: "sans-serif", fontSize: 14, fill: "#000000" },
      },
    ],
    meta: { source: "fabric", fidelity: "exact", createdAt: new Date().toISOString(), generator: "test" },
  };
}

test("deliver: PSD/SVG/PNG 与合成校验", async () => {
  const d = doc();
  const bg = await solidPng(100, 80, { r: 255, g: 255, b: 255, alpha: 255 });
  const subject = await solidPng(30, 30, { r: 255, g: 0, b: 0, alpha: 255 });
  const flat = await sharp({ create: { width: 100, height: 80, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } } })
    .composite([{ input: subject, left: 20, top: 10 }])
    .png()
    .toBuffer();

  const result = await deliver({
    doc: d,
    rasters: [
      { layerId: "bg", data: bg, left: 0, top: 0 },
      { layerId: "subject", data: subject, left: 20, top: 10 },
    ],
    flat,
    formats: ["psd", "svg", "png", "json"],
    version: "v1",
  });

  assert.equal(result.ok, true);
  assert.ok(result.files["测试交付-v1.psd"], "应产出 PSD");
  assert.ok(result.files["测试交付-v1.svg"], "应产出 SVG");
  assert.ok(result.zip.length > 0, "应产出 zip");

  const composite = result.manifest.checks.find((c) => c.kind === "composite");
  assert.equal(composite?.result, "pass");
  const psdCheck = result.manifest.checks.find((c) => c.kind === "psd-roundtrip");
  assert.equal(psdCheck?.result, "pass", psdCheck?.detail);

  const svg = new TextDecoder().decode(result.files["测试交付-v1.svg"]);
  assert.match(svg, /id="bg"/);
  assert.match(svg, /id="subject"/);
  assert.match(svg, /inkscape:label="主体"/);
  assert.match(svg, /MilkTea/, "文字层应保留在 SVG 中");

  const psd = readPsd(Buffer.from(result.files["测试交付-v1.psd"]), { skipLayerImageData: true, skipCompositeImageData: true });
  assert.equal(psd.width, 100);
  assert.equal(psd.height, 80);
  const names = (psd.children ?? []).map((layer) => layer.name);
  // 没有逐层 PNG 的文字层不会写进 PSD，但会在 manifest 里留下 warn
  assert.deepEqual(names, ["背景", "主体"]);
  assert.ok(result.manifest.issues.some((i) => i.code === "DELIVER_PSD_SKIP"));
});

test("deliver: 缺图 / 合成不一致时拒绝产出", async () => {
  const d = doc();
  const bg = await solidPng(100, 80, { r: 0, g: 0, b: 0, alpha: 255 });
  const flat = await solidPng(100, 80, { r: 255, g: 255, b: 255, alpha: 255 });

  await assert.rejects(
    () =>
      deliver({
        doc: d,
        rasters: [{ layerId: "bg", data: bg }],
        flat,
        formats: ["psd", "svg"],
        version: "v1",
      }),
    /合成校验失败/,
  );
});

test("deliver: PSD 缺少逐层 PNG 时直接拒绝", async () => {
  await assert.rejects(
    () =>
      deliver({
        doc: doc(),
        formats: ["psd"],
        version: "v1",
      }),
    /逐层 PNG/,
  );
});

test("deliver: 组层级写进 PSD 且回读顺序一致", async () => {
  const base = doc();
  const grouped: LayerDoc = {
    ...base,
    layers: [
      {
        id: "group-1",
        role: "group",
        name: "主图",
        kind: "group",
        visible: true,
        opacity: 1,
        z: 0,
        bounds: { x: 0, y: 0, width: 100, height: 80 },
        children: base.layers.filter((layer) => layer.id !== "caption").map((layer, i) => ({ ...layer, z: i })),
      },
    ],
  };
  const bg = await solidPng(100, 80, { r: 255, g: 255, b: 255, alpha: 255 });
  const subject = await solidPng(30, 30, { r: 255, g: 0, b: 0, alpha: 255 });
  const flat = await sharp({ create: { width: 100, height: 80, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } } })
    .composite([{ input: subject, left: 20, top: 10 }])
    .png()
    .toBuffer();

  const result = await deliver({
    doc: grouped,
    rasters: [
      { layerId: "bg", data: bg, left: 0, top: 0 },
      { layerId: "subject", data: subject, left: 20, top: 10 },
    ],
    flat,
    formats: ["psd", "svg"],
    version: "v2",
  });
  assert.equal(result.manifest.checks.find((c) => c.kind === "psd-roundtrip")?.result, "pass");
  const psd = readPsd(Buffer.from(result.files["测试交付-v2.psd"]), { skipLayerImageData: true, skipCompositeImageData: true });
  assert.deepEqual((psd.children ?? []).map((layer) => layer.name), ["主图"]);
  assert.deepEqual((psd.children?.[0]?.children ?? []).map((layer) => layer.name), ["背景", "主体"]);
});
