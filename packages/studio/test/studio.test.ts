/**
 * v0.4 Studio 测试：画廊 / 凭据 / 能力表 / 时间轴 / 原子编辑 / 画布 / 快照
 * 全部离线，不需要模型。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import {
  AssetStore,
  CapabilityRegistry,
  EditStack,
  buildTimeline,
  canvasToTimeline,
  compileTimeline,
  createCanvas,
  addLayer,
  normalizeCanvas,
  inverseOf,
  maskSecret,
  resolveSecret,
  validateCanvas,
  validateOp,
  validateTimeline,
} from "@milktea/kernel";
import { Studio } from "../src/index.ts";

function tmp(name: string): string {
  return join(mkdtempSync(join(tmpdir(), `mf-${name}-`)), name);
}

async function png(width = 100, height = 100): Promise<Buffer> {
  const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <rect width="100%" height="100%" fill="#203040"/>
    <circle cx="${width / 2}" cy="${height / 2}" r="${Math.min(width, height) / 4}" fill="#f0a030"/>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

test("资产仓：同字节只落一次盘，引用计数累加", async () => {
  const dir = tmp("store");
  const store = new AssetStore(dir);
  const buf = await png();
  const a = await store.put(buf, { mime: "image/png", actionId: "A-008", tags: ["compress"] });
  const b = await store.put(buf, { mime: "image/png", tags: ["dup"] });
  assert.equal(a.id, b.id);
  assert.deepEqual(b.tags.sort(), ["compress", "dup"]);
  const files = readdirSync(dir).filter((f) => f.endsWith(".png"));
  assert.equal(files.length, 0, "文件在两级分片目录里，不在根目录");
  assert.ok((await store.get(a.id)).length > 0);
  const stats = await store.stats();
  assert.equal(stats.total, 1);
  assert.equal(stats.byMedia.image, 1);
});

test("资产仓：索引里缺文件的条目能被清理", async () => {
  const dir = tmp("prune");
  const store = new AssetStore(dir);
  const entry = await store.put(await png(), { mime: "image/png" });
  const { rmSync } = await import("node:fs");
  rmSync(join(dir, entry.path));
  assert.deepEqual(await store.pruneMissing(), [entry.id]);
  assert.equal((await store.list()).length, 0);
});

test("凭据：env / file / 缺失分别有不同的解析结果", () => {
  const env = resolveSecret("env:MT_TEST_KEY", { env: { MT_TEST_KEY: "sk-abcdefghijkl" } });
  assert.equal(env.value, "sk-abcdefghijkl");
  assert.equal(env.source, "env");

  const missing = resolveSecret("env:MT_NOPE", { env: {} });
  assert.equal(missing.value, undefined);
  assert.match(missing.error ?? "", /未设置/);

  const file = tmp("secrets.json");
  writeFileSync(file, JSON.stringify({ openai: "sk-filevalue123" }));
  const fromFile = resolveSecret(`file:${file}#openai`, {});
  assert.equal(fromFile.value, "sk-filevalue123");

  assert.equal(maskSecret("sk-abcdefghijkl"), "sk-******jkl");
  assert.equal(maskSecret("short"), "***");
});

test("能力表：未知目标、域不匹配、缺能力都报出来", () => {
  const reg = new CapabilityRegistry();
  assert.ok(reg.find("comfyui"));
  assert.equal(reg.supportsDomain("comfyui", "video"), true);
  assert.equal(reg.supportsDomain("comfyui", "audio"), false);

  const unknown = reg.assert({ domain: "image", target: "dream-machine" });
  assert.equal(unknown[0].code, "CAPABILITY_MISSING");

  const wrongDomain = reg.assert({ domain: "audio", target: "dsh-images" });
  assert.ok(wrongDomain.some((i) => i.code === "CAPABILITY_DOMAIN"));

  const noMask = reg.assert({ domain: "image", target: "local", needsMask: true });
  assert.ok(noMask.some((i) => i.code === "CAPABILITY_MASK"));

  const seqOk = reg.assert({ domain: "video", target: "comfyui", needsSequence: true });
  assert.equal(seqOk.length, 0);

  const rec = reg.recommend("video", { sequence: true, preferLocal: true });
  assert.equal(rec[0].id, "comfyui");
});

test("时间轴：重叠是错误，空隙是提醒", () => {
  const overlapping = buildTimeline({
    fps: 24,
    shots: [
      { id: "s1", actionId: "VA-002", startSec: 0, durationSec: 2 },
      { id: "s2", actionId: "VA-002", startSec: 1.5, durationSec: 2 },
    ],
  });
  const issues = validateTimeline(overlapping);
  assert.ok(issues.some((i) => i.code === "TIMELINE_OVERLAP" && i.level === "error"));

  const gapped = buildTimeline({
    fps: 24,
    shots: [
      { id: "s1", actionId: "VA-002", startSec: 0, durationSec: 1 },
      { id: "s2", actionId: "VA-002", startSec: 2, durationSec: 1 },
    ],
  });
  assert.ok(validateTimeline(gapped).some((i) => i.code === "TIMELINE_GAP" && i.level === "warn"));
});

test("时间轴：编译出确定的帧区间", () => {
  const tl = buildTimeline({
    fps: 24,
    shots: [
      { id: "s1", actionId: "VA-002", durationSec: 2, target: "comfyui" },
      { id: "s2", actionId: "VA-002", durationSec: 1 },
    ],
  });
  const plan = compileTimeline(tl);
  assert.equal(plan.ok, true);
  assert.equal(plan.frames.length, 2);
  assert.deepEqual([plan.frames[0].fromFrame, plan.frames[0].toFrame], [0, 48]);
  assert.deepEqual([plan.frames[1].fromFrame, plan.frames[1].toFrame], [48, 72]);
  assert.equal(plan.totalFrames, 72);
  assert.equal(plan.durationSec, 3);
});

test("原子编辑：几何操作逆回快照，调色可数学抵消", () => {
  assert.equal(inverseOf({ op: "crop", x: 0, y: 0, width: 10, height: 10 }), "restore-asset");
  const grade = inverseOf({ op: "grade", brightness: 2, saturation: 0.5 });
  assert.deepEqual(grade, { op: "grade", brightness: 0.5, saturation: 2, gamma: 1 });
  assert.equal(validateOp({ op: "crop", x: -1, y: 0, width: 10, height: 10 }).length > 0, true);
  assert.equal(validateOp({ op: "text", text: "", x: 0, y: 0 }).length > 0, true);
});

test("撤销栈：undo 后能 redo 回到同一条", () => {
  const stack = new EditStack();
  stack.push({ op: "resize", width: 50, height: 50 });
  const second = stack.push({ op: "grade", brightness: 1.2 });
  assert.equal(stack.size, 2);
  assert.equal(stack.undo()?.seq, second.seq);
  assert.equal(stack.canRedo, true);
  assert.equal(stack.redo()?.seq, second.seq);
  assert.equal(stack.size, 2);
});

test("画布：重复图层 id 报错，canvasto timeline 铺成镜头", () => {
  const doc = createCanvas({ width: 1080, height: 1920, fps: 24 });
  const withLayers = normalizeCanvas({
    ...doc,
    layers: [
      { id: "l1", kind: "image", assetId: "a1", x: 0, y: 0, width: 500, height: 500, z: 0, actionId: "A-001" },
      { id: "l2", kind: "text", text: "标题", x: 40, y: 900, width: 300, height: 80, z: 1, durationSec: 1 },
    ],
  });
  assert.equal(validateCanvas(withLayers).filter((i) => i.level === "error").length, 0);

  const broken = { ...withLayers, layers: [...withLayers.layers, { ...withLayers.layers[0], z: 2 }] };
  assert.ok(validateCanvas(broken).some((i) => i.code === "CANVAS_LAYER_ID"));

  const tl = canvasToTimeline(withLayers);
  assert.equal(tl.shots.length, 2);
  assert.equal(tl.fps, 24);
  assert.equal(tl.canvasId, doc.id);

  const stacked = addLayer(doc, { id: "l9", kind: "shape", x: 0, y: 0, width: 10, height: 10 });
  assert.equal(stacked.layers[0].z, 0);
});

test("Studio：两步编辑可撤销，尺寸随操作回退", async () => {
  const dir = tmp("studio");
  const studio = await Studio.open({ dir });
  const base = await studio.store.put(await png(100, 100), { mime: "image/png", media: "image", tags: ["base"] });

  const step1 = await studio.applyOps(base.id, [{ op: "resize", width: 60, height: 60 }]);
  assert.equal(step1.entry.width, 60);

  const step2 = await studio.applyOps(step1.entry.id, [{ op: "crop", x: 0, y: 0, width: 30, height: 30 }]);
  assert.equal(step2.entry.width, 30);

  const undone = await studio.undo(step1.entry.id);
  assert.ok(undone.entry);
  assert.equal(undone.entry!.width, 60);

  const back = await studio.undo(step1.entry.id);
  assert.equal(back.entry, undefined, "撤到空栈时不该再产出新素材");
  assert.equal(back.canUndo, false);

  const redone = await studio.redo(step1.entry.id);
  assert.equal(redone.entry.width, 60);

  const stats = await studio.stats();
  // 重放同一组操作会产出相同字节，被 sha256 去重，所以三条素材而不是五条
  assert.equal(stats.total, 3);
});

test("Studio：快照能还原画布与画廊指针", async () => {
  const dir = tmp("snap");
  const studio = await Studio.open({ dir });
  const asset = await studio.store.put(await png(80, 80), { mime: "image/png", media: "image" });
  const canvas = addLayer(createCanvas({ width: 720, height: 1280, fps: 30, id: "cv-1" }), {
    id: "layer-1",
    kind: "image",
    assetId: asset.id,
    x: 0,
    y: 0,
    width: 720,
    height: 1280,
    actionId: "VA-002",
  });
  const saved = await studio.saveCanvas(canvas, "第一版");
  const snap = await studio.snapshot("v1", { canvasId: saved.entry.id, galleryIds: [asset.id, saved.entry.id], note: "初稿" });

  const restored = await studio.restore(snap.id);
  assert.equal(restored.snapshot.label, "v1");
  assert.equal(restored.canvas?.id, "cv-1");
  assert.equal(restored.gallery.length, 2);
  assert.equal(restored.snapshot.note, "初稿");
});

test("Studio：序列编排带能力校验，非法目标直接拦下", async () => {
  const dir = tmp("plan");
  const studio = await Studio.open({ dir });
  const ok = buildTimeline({
    fps: 24,
    shots: [
      { id: "s1", actionId: "VA-002", durationSec: 2, target: "comfyui" },
      { id: "s2", actionId: "VA-002", durationSec: 2, target: "seedance" },
    ],
  });
  const plan = studio.planSequence(ok);
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.targets.sort(), ["comfyui", "seedance"]);
  assert.equal(plan.capabilityIssues.length, 0);

  const bad = buildTimeline({ shots: [{ id: "s1", actionId: "VA-002", durationSec: 1, target: "no-such-target" }] });
  const badPlan = studio.planSequence(bad);
  assert.equal(badPlan.ok, false);
  assert.ok(badPlan.capabilityIssues.some((i) => i.code === "CAPABILITY_MISSING"));
});

test("Studio：manifest 汇总能力表与画廊", async () => {
  const dir = tmp("manifest");
  const studio = await Studio.open({ dir });
  await studio.store.put(await png(40, 40), { mime: "image/png", media: "image" });
  await studio.snapshot("基线");
  const manifest = await studio.manifest();
  assert.equal(manifest.version, "0.4.0");
  assert.ok((manifest.providers as unknown[]).length >= 10);
  assert.equal((manifest.snapshots as unknown[]).length, 1);
});

test("Studio：分层交付落盘为 deliverable zip", async () => {
  const dir = tmp("deliver");
  const studio = await Studio.open({ dir });
  const bg = await sharp({ create: { width: 60, height: 40, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } } }).png().toBuffer();
  const subject = await sharp({ create: { width: 20, height: 20, channels: 4, background: { r: 220, g: 40, b: 30, alpha: 1 } } }).png().toBuffer();
  const flat = await sharp({ create: { width: 60, height: 40, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } } })
    .composite([{ input: subject, left: 20, top: 10 }])
    .png()
    .toBuffer();

  const doc = {
    version: 1 as const,
    id: "d1",
    name: "交付测试",
    width: 60,
    height: 40,
    background: "#ffffff",
    layers: [
      { id: "bg", role: "background" as const, name: "背景", kind: "image" as const, visible: true, opacity: 1, z: 0, bounds: { x: 0, y: 0, width: 60, height: 40 } },
      { id: "hero", role: "subject" as const, name: "主体", kind: "image" as const, visible: true, opacity: 1, z: 1, bounds: { x: 20, y: 10, width: 20, height: 20 } },
    ],
    meta: { source: "fabric" as const, fidelity: "exact" as const, createdAt: new Date().toISOString(), generator: "test" },
  };

  const { entry, result } = await studio.deliver({
    doc,
    rasters: [
      { layerId: "bg", data: bg, left: 0, top: 0 },
      { layerId: "hero", data: subject, left: 20, top: 10 },
    ],
    flat,
    formats: ["psd", "svg", "png", "json"],
    version: "v1",
  });

  assert.equal(entry.kind, "deliverable");
  assert.equal(entry.mime, "application/zip");
  assert.ok(entry.bytes > 0);
  assert.equal(result.manifest.checks.find((c) => c.kind === "composite")?.result, "pass");
  assert.equal(result.manifest.checks.find((c) => c.kind === "psd-roundtrip")?.result, "pass");
  const list = await studio.gallery({ kind: "deliverable" });
  assert.equal(list.length, 1);
  assert.equal(list[0].id, entry.id);
});
