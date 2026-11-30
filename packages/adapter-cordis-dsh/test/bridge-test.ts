/**
 * 桥接层单测：验证"正常出图"、"缺预处理执行器"、"非法编号"三条路径。
 *   node packages/adapter-cordis-dsh/test/bridge-test.ts
 */
import { createGateway } from "@mediaforge/gateway";
import { createBridge } from "../src/bridge.ts";

const gateway = createGateway();
const calls: Array<Record<string, unknown>> = [];
const preCalls: Array<Record<string, unknown>> = [];

const bridge = createBridge({
  gateway,
  generateImage: async (args) => {
    calls.push(args as unknown as Record<string, unknown>);
    return { images: ["mock://out-1.png"] };
  },
});

function assert(cond: unknown, label: string): void {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}`);
  if (!cond) process.exitCode = 1;
}

const r1 = await bridge.generate({ bundleId: "B-01", referenceImage: "https://example.com/a.jpg", customPrompt: "手中奶茶" });
assert(r1.ok && r1.images?.[0] === "mock://out-1.png", "B-01 走 dsh-images 出图");
assert(String(calls[0]?.prompt).includes("gentle storybook"), "payload 已带风格语义");
assert(calls[0]?.reference_image === "https://example.com/a.jpg", "参考图已透传");

const r2 = await bridge.generate({ actionId: "A-004", referenceImage: "https://example.com/b.png" });
assert(!r2.ok && Boolean(r2.needsExecutor), "抠图动作在缺少预处理执行器时明确报缺，而不是假装成功");

const r3 = await bridge.generate({ actionId: "A-002", styleIds: ["S-999"], referenceImage: "https://example.com/c.jpg" });
assert(!r3.ok && r3.result.errors.length > 0, "非法编号在桥接层同样被拦下");

// 提供预处理执行器后，抠图走另一条链路，且任务名是 kind 而不是编号
const bridge2 = createBridge({
  gateway,
  generateImage: async () => ({ images: [] }),
  preprocess: async (args) => {
    preCalls.push(args as unknown as Record<string, unknown>);
    return { images: ["mock://cutout.png"] };
  },
});
const r4 = await bridge2.generate({ actionId: "A-004", referenceImage: "https://example.com/d.png" });
assert(r4.ok && r4.images?.[0] === "mock://cutout.png", "有预处理执行器时抠图走 preprocess");
assert(preCalls[0]?.task === "cutout", "预处理任务名是 cutout 而不是 A-004");
