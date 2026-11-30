/**
 * 形态 B：OpenClaw 轻插件。
 *
 * 刻意不 import 任何 OpenClaw SDK：宿主在激活时把 api 注入进来。
 * 同一份代码可以挂到任何提供 registerTool 的平台（Codex / WorkBuddy / Claude Code 插件）。
 */
import type { Domain, Gateway, Selection } from "@mediaforge/gateway";
import { createGateway } from "@mediaforge/gateway";

export interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  handler: (args: Record<string, unknown>) => Promise<unknown> | unknown;
}

export interface PluginApi {
  registerTool: (spec: ToolSpec) => void;
  log?: (message: string) => void;
}

const DOMAIN_ENUM = ["image", "video", "audio"];

const SELECTION_PROPS = {
  domain: { type: "string", enum: DOMAIN_ENUM, description: "不填时按编号前缀自动识别" },
  actionId: { type: "string" },
  styleIds: { type: "array", items: { type: "string" }, description: "图片风格 / 视频风格 / 音频音色编号" },
  specId: { type: "string" },
  paramId: { type: "string" },
  constraintIds: { type: "array", items: { type: "string" } },
  bundleId: { type: "string" },
  customPrompt: { type: "string" },
  referenceImage: { type: "string" },
  firstFrame: { type: "string" },
  lastFrame: { type: "string" },
  referenceAudio: { type: "string" },
  target: { type: "string", description: "执行目标，如 dsh-images / sd / seedance / kling / tts" },
  loose: { type: "boolean", description: "true 时把可降级规则冲突变成告警" },
};

export function activate(api: PluginApi, options: { gateway?: Gateway } = {}): void {
  const gw = options.gateway ?? createGateway();

  api.registerTool({
    name: "mediaforge_compose",
    description:
      "把图片 / 视频 / 音频的编号组合编译成通过规则校验的模型请求体；只做编排，不出图。校验失败时返回 errors，不要吞掉。",
    parameters: { type: "object", properties: SELECTION_PROPS },
    handler: (args) => gw.compose(args as unknown as Selection, { domain: args.domain as Domain | undefined }),
  });

  api.registerTool({
    name: "mediaforge_search",
    description: "自然语言检索候选编号组合（可跨三个域）；先把候选给用户确认，再调用 mediaforge_compose。",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string" },
        domain: { type: "string", enum: DOMAIN_ENUM },
        limit: { type: "number" },
      },
      required: ["query"],
    },
    handler: (args) =>
      gw.search(String(args.query ?? ""), {
        domain: args.domain as Domain | undefined,
        limit: Number(args.limit ?? 3),
      }),
  });

  api.registerTool({
    name: "mediaforge_domains",
    description: "列出当前加载的三个媒体域与各自的编号统计，用来确认宿主的编排能力边界。",
    parameters: { type: "object", properties: {} },
    handler: () => ({ domains: gw.domains, stats: gw.stats() }),
  });

  const stats = gw.stats();
  api.log?.(
    `MediaForge 已就绪：image ${stats.image.actions} / video ${stats.video.actions} / audio ${stats.audio.actions} 个动作`,
  );
}

export default activate;
