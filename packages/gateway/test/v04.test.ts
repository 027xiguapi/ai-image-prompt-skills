/**
 * v0.4 接线测试：ComfyUI 目标编译、SKILL 资源包（prompt-spec / resources）导出。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGateway } from "../src/index.ts";
import { exportSkill } from "@mediaforge/kernel";

const gw = createGateway();

test("VA-008 帧序列动作默认编译到 comfyui，参数走本地动画预设", () => {
  const result = gw.compose({ actionId: "VA-008", paramId: "VP-05", firstFrame: "./frame.png", customPrompt: "产品三段分镜" });
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  const payload = result.payload!;
  assert.equal(payload.target, "comfyui");
  assert.equal(payload.params.task, "sequence");
  assert.equal(payload.params.workflow, "default-animate");
  assert.equal(payload.params.fps, 24);
  assert.equal(payload.assets?.firstFrame, "./frame.png");
  assert.equal(payload.meta.actionId, "VA-008");
});

test("VA-008 支持指定 target 换成云端", () => {
  const result = gw.compose({ actionId: "VA-008", target: "seedance", firstFrame: "./frame.png" });
  assert.equal(result.ok, true);
  assert.equal(result.payload?.target, "seedance");
  assert.equal(result.payload?.params.task, "sequence");
});

test("VA-008 缺首帧时明确拒绝，不静默降级", () => {
  const result = gw.compose({ actionId: "VA-008" });
  assert.equal(result.ok, false);
  assert.equal(result.errors[0]?.code, "REFERENCE_REQUIRED");
});

test("SKILL 资源包带 prompt-spec 与带 hash 的资源清单", () => {
  const out = join(mkdtempSync(join(tmpdir(), "mf-skill-")), "skill-image");
  const entry = gw.entries.get("image")!;
  exportSkill({ outDir: out, catalog: entry.catalog, module: entry.module });

  const specPath = join(out, "references", "prompt-spec.json");
  const resourcesPath = join(out, "references", "resources.json");
  assert.equal(existsSync(specPath), true);
  assert.equal(existsSync(resourcesPath), true);

  const spec = JSON.parse(readFileSync(specPath, "utf8"));
  assert.equal(spec.domain, "image");
  assert.equal(spec.counts.actions, entry.catalog.actions.size);
  assert.deepEqual(spec.renderOrder, ["action", "styles", "colors", "spec", "param", "constraints", "customPrompt"]);
  assert.ok(spec.forbidden.length >= 3);

  const resources = JSON.parse(readFileSync(resourcesPath, "utf8"));
  const actions = resources.packs.find((p: { name: string }) => p.name === "actions");
  assert.equal(actions.count, entry.catalog.actions.size);
  assert.match(actions.hash, /^[0-9a-f]{12}$/);
  assert.ok(resources.packs.find((p: { name: string }) => p.name === "styles").ids.length > 0);
});
