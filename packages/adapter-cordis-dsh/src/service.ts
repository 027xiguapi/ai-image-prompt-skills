/**
 * 形态 C：Cordis Service 骨架。
 *
 * 这里同样不 import cordis：Context 由宿主注入，便于在非 DSH 环境下单测。
 * 真实接入时把 register 改成 ctx.plugin({ name, apply })，其余逻辑不用动。
 */
import type { Domain, Selection } from "@mediaforge/gateway";
import { createGateway } from "@mediaforge/gateway";
import { createBridge, type BridgeDeps } from "./bridge.ts";

export interface CordisContextLike {
  register: (name: string, factory: () => unknown) => void;
  tool?: (spec: { name: string; description: string; handler: (args: Record<string, unknown>) => unknown }) => void;
  on?: (event: string, handler: (...args: unknown[]) => unknown) => void;
  logger?: { info: (msg: string) => void; warn: (msg: string) => void };
}

export type ServiceOptions = Omit<BridgeDeps, "gateway">;

export function createMediaForgeService(ctx: CordisContextLike, options: ServiceOptions) {
  const gateway = createGateway();

  for (const [domain, entry] of gateway.entries) {
    if (entry.catalog.loadErrors.length > 0) {
      throw new Error(`${domain} catalog 校验失败: ${entry.catalog.loadErrors.join("; ")}`);
    }
  }

  const bridge = createBridge({ gateway, ...options });

  ctx.register("MediaForge", () => ({ gateway, generate: bridge.generate }));

  ctx.tool?.({
    name: "mediaforge_generate",
    description: "选号 → 校验 → 编排 → 调用宿主已有的出图 / 出片能力。参数用编号，不要自己写提示词。",
    handler: (args) =>
      bridge.generate(args as unknown as Selection, (args.domain as Domain | undefined) ?? "image"),
  });

  ctx.on?.("session:start", () => {
    const stats = gateway.stats();
    ctx.logger?.info(
      `MediaForge: image ${stats.image.actions} / video ${stats.video.actions} / audio ${stats.audio.actions} actions`,
    );
  });

  return { gateway, bridge };
}
