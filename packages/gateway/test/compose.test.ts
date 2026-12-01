/**
 * 编排测试：node --test packages/gateway/test/compose.test.ts
 *
 * 覆盖三个域的编号展开、规则校验、模型键过滤与跨域识别。
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createGateway, DOMAINS } from "../src/index.ts";

const gw = createGateway();

test("三个域的 catalog 都能干净加载", () => {
  const stats = gw.stats();
  for (const domain of DOMAINS) {
    assert.equal(stats[domain].loadErrors, 0, `${domain} 有加载错误: ${JSON.stringify(gw.entries.get(domain)?.catalog.loadErrors)}`);
    assert.ok(stats[domain].actions > 0, `${domain} 没有动作`);
    assert.ok(stats[domain].bundles > 0, `${domain} 没有预设包`);
  }
});

test("图片预设包 B-01 展开成完整组合", () => {
  const r = gw.compose({ bundleId: "B-01", referenceImage: "https://x/a.jpg" });
  assert.equal(r.ok, true);
  assert.equal(r.domain, "image");
  assert.ok(r.instruction);
  assert.equal(r.instruction.action.id, "A-002");
  assert.deepEqual(r.instruction.styles.map((s) => s.id), ["S-012"]);
  assert.equal(r.instruction.spec?.id, "SP-01");
  assert.equal(r.instruction.param?.id, "P-02");
  assert.deepEqual(r.instruction.constraints.map((c) => c.id), ["K-01", "K-04"]);
});

test("空数组不等于显式选择，不覆盖预设包默认", () => {
  const a = gw.compose({ bundleId: "B-01", referenceImage: "https://x/a.jpg", styleIds: [] });
  assert.equal(a.ok, true);
  assert.deepEqual(a.instruction?.styles.map((s) => s.id), ["S-012"]);
});

test("显式编号覆盖预设包默认", () => {
  const r = gw.compose({ bundleId: "B-01", referenceImage: "https://x/a.jpg", styleIds: ["S-004"], specId: "SP-03" });
  assert.equal(r.ok, true);
  assert.deepEqual(r.instruction?.styles.map((s) => s.id), ["S-004"]);
  assert.equal(r.instruction?.spec?.id, "SP-03");
});

test("SD 只映射自己认识的参数键", () => {
  const r = gw.compose({ actionId: "A-001", styleIds: ["S-012"], specId: "SP-01", paramId: "P-02", target: "sd" });
  assert.equal(r.ok, true);
  const params = r.payload?.params as Record<string, unknown>;
  assert.equal(params.denoising_strength, 0.55);
  assert.equal(params.ip_adapter_weight, 1.5);
  assert.equal(params.aspect_ratio, undefined, "SD 不该出现 aspect_ratio");
  assert.equal(params.image_weight, undefined, "SD 不该出现 image_weight");
  assert.equal(params.width, 1024);
});

test("同一编号在 SD 与 Flux 下正向语义完全一致", () => {
  const base = { actionId: "A-001", styleIds: ["S-012"], specId: "SP-02", paramId: "P-02" };
  const sd = gw.compose({ ...base, target: "sd" });
  const flux = gw.compose({ ...base, target: "flux" });
  assert.equal(sd.payload?.positive, flux.payload?.positive);
  assert.notEqual((sd.payload?.params as Record<string, unknown>).denoising_strength, undefined);
  assert.notEqual((flux.payload?.params as Record<string, unknown>).image_strength, undefined);
});

test("Midjourney 把参数写成后缀", () => {
  const r = gw.compose({ actionId: "A-001", styleIds: ["S-012"], specId: "SP-02", paramId: "P-02", target: "midjourney" });
  assert.equal(r.ok, true);
  assert.match(r.payload?.positive ?? "", /--ar 3:4/);
  assert.match(r.payload?.positive ?? "", /--iw 1.5/);
});

test("图生图缺参考图被拒绝", () => {
  const r = gw.compose({ actionId: "A-002" });
  assert.equal(r.ok, false);
  assert.equal(r.errors[0]?.code, "REFERENCE_REQUIRED");
});

test("抠图动作不允许携带风格", () => {
  const r = gw.compose({ actionId: "A-004", styleIds: ["S-001"], referenceImage: "https://x/a.jpg" });
  assert.equal(r.ok, false);
  assert.equal(r.errors[0]?.code, "STYLE_NOT_ALLOWED");
});

test("未知编号被拒绝", () => {
  const r = gw.compose({ domain: "image", actionId: "A-999" });
  assert.equal(r.ok, false);
  assert.equal(r.errors[0]?.code, "UNKNOWN_ID");
});

test("主题色进入正向提示词与 meta", () => {
  const r = gw.compose({ actionId: "A-001", colorIds: ["C-01"] });
  assert.equal(r.ok, true);
  assert.equal(r.instruction?.colors.map((c) => c.id).join(","), "C-01");
  assert.match(r.payload?.positive ?? "", /Theme color: Klein Blue/);
  assert.deepEqual(r.payload?.meta.colorIds, ["C-01"]);
});

test("不接受配色的动作带主题色被拒绝", () => {
  const r = gw.compose({ actionId: "A-004", colorIds: ["C-01"], referenceImage: "https://x/a.jpg" });
  assert.equal(r.ok, false);
  assert.equal(r.errors[0]?.code, "COLOR_NOT_ALLOWED");
});

test("未知主题色编号被拒绝", () => {
  const r = gw.compose({ actionId: "A-001", colorIds: ["C-999"] });
  assert.equal(r.ok, false);
  assert.equal(r.errors[0]?.code, "UNKNOWN_ID");
});

test("超过两个主题色给出告警", () => {
  const r = gw.compose({ actionId: "A-001", colorIds: ["C-01", "C-07", "C-19"] });
  assert.equal(r.ok, true);
  assert.ok(r.warnings.some((w) => w.code === "COLOR_TOO_MANY"));
});

test("激活策略随 meta 落盘，未标定模型走全局兜底", () => {
  const r = gw.compose({ actionId: "A-001", styleIds: ["S-012"] });
  assert.equal(r.ok, true);
  const activation = r.payload?.meta.activation ?? {};
  assert.deepEqual(Object.keys(activation), ["S-012"]);
  assert.equal(activation["S-012"].nameActivation, "unknown");
  assert.equal(activation["S-012"].traitsActivation, "none");
  assert.equal(activation["S-012"].useReferenceImage, true);
});

test("同族风格给出告警而不是报错", () => {
  const r = gw.compose({ actionId: "A-001", styleIds: ["S-002", "S-013"] });
  assert.equal(r.ok, true);
  assert.ok(r.warnings.some((w) => w.code === "STYLE_FAMILY_CONFLICT"));
});

test("执行目标不支持时回退并告警", () => {
  const r = gw.compose({ actionId: "A-001", styleIds: ["S-012"], target: "kling" });
  assert.equal(r.ok, true);
  assert.equal(r.payload?.target, "dsh-images");
  assert.ok(r.warnings.some((w) => w.code === "TARGET_NOT_SUPPORTED"));
});

test("视频预设包 VB-02 生成带首帧的 seedance 请求体", () => {
  const r = gw.compose({ bundleId: "VB-02", firstFrame: "https://x/f.png" });
  assert.equal(r.ok, true);
  assert.equal(r.domain, "video");
  assert.equal(r.payload?.target, "seedance");
  const params = r.payload?.params as Record<string, unknown>;
  assert.equal(params.first_frame_image, "https://x/f.png");
  assert.equal(params.duration, 5);
  assert.equal(params.fps, 24);
  assert.equal(params.ratio, "9:16");
});

test("视频首尾帧：kling 用 image_tail 承载尾帧", () => {
  const r = gw.compose({
    bundleId: "VB-03",
    firstFrame: "https://x/f.png",
    lastFrame: "https://x/l.png",
    target: "kling",
  });
  assert.equal(r.ok, true);
  assert.equal(r.payload?.target, "kling");
  const params = r.payload?.params as Record<string, unknown>;
  assert.equal(params.image, "https://x/f.png");
  assert.equal(params.image_tail, "https://x/l.png");
});

test("转码动作不产出画面描述，只下发任务", () => {
  const r = gw.compose({ actionId: "VA-007", referenceImage: "https://x/v.mp4", specId: "VSP-02" });
  assert.equal(r.ok, true);
  assert.equal(r.payload?.target, "ffmpeg");
  const params = r.payload?.params as Record<string, unknown>;
  assert.equal(params.task, "transcode");
  assert.ok((r.payload?.positive ?? "").length > 0, "promptless 仍保留动作语义");
});

test("音频预设包 AB-02 生成 TTS 请求体", () => {
  const r = gw.compose({ bundleId: "AB-02" });
  assert.equal(r.ok, true);
  assert.equal(r.domain, "audio");
  assert.equal(r.payload?.target, "tts");
  const params = r.payload?.params as Record<string, unknown>;
  assert.deepEqual(params.voice_ids, ["AV-004"]);
  assert.equal(params.sampleRate, 48000);
  assert.equal(params.channels, 2);
  assert.equal(params.speed, 1);
});

test("人声分离走 audio-proc 且不带参数预设", () => {
  const r = gw.compose({ actionId: "AU-005", referenceAudio: "https://x/a.wav" });
  assert.equal(r.ok, true);
  assert.equal(r.payload?.target, "audio-proc");
  const params = r.payload?.params as Record<string, unknown>;
  assert.equal(params.task, "separate");
  assert.equal(params.input, "https://x/a.wav");
});

test("网关按编号前缀识别媒体域", () => {
  assert.equal(gw.detect({ bundleId: "B-01" }), "image");
  assert.equal(gw.detect({ bundleId: "VB-02" }), "video");
  assert.equal(gw.detect({ bundleId: "AB-01" }), "audio");
  assert.equal(gw.detect({ actionId: "VA-001" }), "video");
  assert.equal(gw.detect({ actionId: "AU-003" }), "audio");
});

test("识别不出域时明确报错", () => {
  const r = gw.compose({ actionId: "X-001" });
  assert.equal(r.ok, false);
  assert.equal(r.errors[0]?.code, "DOMAIN_UNKNOWN");
});

test("loose 模式把可降级错误变成告警", () => {
  const r = gw.compose({ actionId: "A-004", styleIds: ["S-001"], referenceImage: "https://x/a.jpg", loose: true });
  assert.equal(r.ok, true);
  assert.ok(r.warnings.some((w) => w.code === "STYLE_NOT_ALLOWED"));
});

test("检索：视频强词硬路由到视频域", () => {
  const hits = gw.search("把照片做成动漫风的竖屏短视频");
  assert.ok(hits.length > 0);
  assert.equal(hits[0].domain, "video");
  assert.equal(hits[0].suggestion.actionId, "VA-002");
});

test("检索：抠图需求落到图片域 A-004", () => {
  const hits = gw.search("帮我把这张图抠出来换白底");
  assert.equal(hits[0].domain, "image");
  assert.equal(hits[0].suggestion.actionId, "A-004");
});

test("检索：背景音乐落到音频域", () => {
  const hits = gw.search("给我一条奶茶店宣传片的背景音乐");
  assert.equal(hits[0].domain, "audio");
  assert.equal(hits[0].suggestion.actionId, "AU-003");
});

test("检索：配色编号进入推荐组合", () => {
  const hits = gw.search("做成克莱因蓝的插画", { domain: "image" });
  assert.ok(hits.length > 0);
  assert.ok(hits[0].suggestion.colorIds?.includes("C-01"));
});

test("检索：无有效信号时不给推荐", () => {
  assert.deepEqual(gw.search("随便来点什么"), []);
  assert.deepEqual(gw.search(""), []);
});

test("首尾帧动作缺首帧素材被拒绝", () => {
  const r = gw.compose({ actionId: "VA-003", specId: "VSP-04" });
  assert.equal(r.ok, false);
  assert.equal(r.errors[0]?.code, "REFERENCE_REQUIRED");
});

test("声音克隆缺参考音频被拒绝", () => {
  const r = gw.compose({ actionId: "AU-002" });
  assert.equal(r.ok, false);
  assert.equal(r.errors[0]?.code, "REFERENCE_REQUIRED");
});
