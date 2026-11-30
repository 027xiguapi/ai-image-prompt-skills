/**
 * 三域演示：node packages/gateway/test/demo.ts image|video|audio|all
 *
 * 用 mock 执行器各跑一遍，产出可打开的 SVG 卡片，用来确认编排长什么样。
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Domain, Selection } from "@mediaforge/kernel";
import { MockExecutor } from "@mediaforge/kernel";
import { createGateway } from "../src/index.ts";

const gw = createGateway();

const CASES: Record<Domain, Selection> = {
  image: { actionId: "A-002", styleIds: ["S-012"], specId: "SP-01", paramId: "P-02", constraintIds: ["K-01"], referenceImage: "https://x/me.jpg", customPrompt: "手里握着奶茶" },
  video: { bundleId: "VB-02", firstFrame: "https://x/frame.png", customPrompt: "镜头慢慢推近" },
  audio: { bundleId: "AB-01", customPrompt: "今天上新了三款奶茶" },
};

async function main(): Promise<void> {
  const arg = (process.argv[2] ?? "all") as Domain | "all";
  const targets: Domain[] = arg === "all" ? ["image", "video", "audio"] : [arg];
  const outDir = "out/demo";
  mkdirSync(outDir, { recursive: true });

  for (const domain of targets) {
    const selection = CASES[domain];
    if (!selection) {
      console.log(`未知域 ${domain}，可选 image / video / audio / all`);
      process.exitCode = 1;
      continue;
    }

    const r = await gw.run(selection, { executors: [new MockExecutor()] });
    if (!r.ok) {
      console.log(JSON.stringify({ domain, ok: false, error: r.error, warnings: r.warnings }, null, 2));
      continue;
    }

    const assets = (r.execution as { assets: Array<{ svg?: string }> }).assets;
    const file = join(outDir, `${domain}.svg`);
    if (assets[0]?.svg) writeFileSync(file, assets[0].svg, "utf8");

    const instruction = r.compose?.ok ? r.compose.instruction : undefined;
    console.log(
      JSON.stringify(
        {
          domain,
          ok: true,
          combo: instruction
            ? [instruction.action.id, ...instruction.styles.map((s) => s.id), instruction.spec?.id, instruction.param?.id]
                .filter(Boolean)
                .join(" ")
            : undefined,
          target: r.payload?.target,
          file,
        },
        null,
        2,
      ),
    );
  }
}

await main();
