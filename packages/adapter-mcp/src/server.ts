/**
 * 形态 D：MCP stdio server（三域统一入口）。
 *
 * 零依赖最小实现，支持 initialize / tools/list / tools/call。
 * 给千文、豆包、Claude Code 以及任何 MCP 客户端提供同一套编排能力。
 *
 * 注意：stdout 只能输出 JSON-RPC 帧，日志一律走 stderr。
 */
import { createInterface } from "node:readline";
import type { Domain, Selection } from "@mediaforge/gateway";
import { createGateway } from "@mediaforge/gateway";

const gw = createGateway();
const SERVER_INFO = { name: "MediaForge", version: "0.2.0" };
const PROTOCOL_VERSION = "2024-11-05";

const assetsNote = "图片用 referenceImage；视频用 firstFrame / lastFrame；音频用 referenceAudio";
const domainSchema = { type: "string", enum: ["image", "video", "audio"], description: "不填则按编号前缀自动识别" };

const SELECTION_PROPS = {
  domain: domainSchema,
  actionId: { type: "string", description: "动作编号：A- / VA- / AU-" },
  bundleId: { type: "string", description: "预设包编号：B- / VB- / AB-" },
  styleIds: { type: "array", items: { type: "string" }, description: "S- 风格 / VS- 视频风格 / AV- 音色" },
  specId: { type: "string", description: "SP- / VSP- / ASP-" },
  paramId: { type: "string", description: "P- / VP- / AP-" },
  constraintIds: { type: "array", items: { type: "string" }, description: "K- / VK- / AK-" },
  customPrompt: { type: "string", description: "用户补充描述，永远排在编号语义之后" },
  referenceImage: { type: "string" },
  firstFrame: { type: "string" },
  lastFrame: { type: "string" },
  referenceAudio: { type: "string" },
  target: { type: "string", description: "执行目标，如 dsh-images / sd / seedance / kling / tts" },
  loose: { type: "boolean" },
};

const TOOLS = [
  {
    name: "mediaforge_domains",
    description: "列出已加载的三个媒体域与编号统计。先看能力边界，再决定用哪个编号体系。",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "mediaforge_search",
    description: "自然语言检索候选编号组合（自动路由到图片 / 视频 / 音频域）。先把候选给用户确认。",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" }, domain: domainSchema, limit: { type: "number" } },
      required: ["query"],
    },
  },
  {
    name: "mediaforge_compose",
    description: `把编号组合编译成通过规则校验的模型请求体，只做编排不出图。${assetsNote}。`,
    inputSchema: { type: "object", properties: SELECTION_PROPS },
  },
  {
    name: "mediaforge_run",
    description: `编排并执行，返回资产（url / b64 / svg）。执行器由配置决定；没有可用执行器会明确报 NO_EXECUTOR。${assetsNote}。`,
    inputSchema: {
      type: "object",
      properties: {
        ...SELECTION_PROPS,
        configPath: { type: "string", description: "配置文件路径，默认 ./mediaforge.config.json" },
      },
    },
  },
];

function send(id: unknown, result: unknown): void {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");
}

function sendError(id: unknown, code: number, message: string): void {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }) + "\n");
}

function handle(msg: Record<string, unknown>): void {
  const { id, method, params } = msg as { id: unknown; method: string; params?: Record<string, unknown> };

  switch (method) {
    case "initialize":
      send(id, { protocolVersion: PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: SERVER_INFO });
      return;

    case "notifications/initialized":
      return;

    case "tools/list":
      send(id, { tools: TOOLS });
      return;

    case "tools/call": {
      const name = params?.name as string;
      const args = (params?.arguments ?? {}) as Record<string, unknown>;
      const domain = args.domain as Domain | undefined;

      if (name === "mediaforge_domains") {
        send(id, { content: [{ type: "text", text: JSON.stringify({ domains: gw.domains, stats: gw.stats() }, null, 2) }] });
        return;
      }

      if (name === "mediaforge_search") {
        const hits = gw.search(String(args.query ?? ""), { domain, limit: Number(args.limit ?? 3) });
        send(id, { content: [{ type: "text", text: JSON.stringify(hits, null, 2) }] });
        return;
      }

      if (name === "mediaforge_compose") {
        const result = gw.compose(args as unknown as Selection, { domain });
        send(id, { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], isError: !result.ok });
        return;
      }

      if (name === "mediaforge_run") {
        void gw
          .run(args as unknown as Selection, { domain, configPath: args.configPath as string | undefined })
          .then((result) =>
            send(id, { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], isError: !result.ok }),
          )
          .catch((e: Error) => sendError(id, -32603, e.message));
        return;
      }

      sendError(id, -32602, `未知工具 ${name}`);
      return;
    }

    default:
      if (id !== undefined && id !== null) sendError(id, -32601, `不支持的方法 ${method}`);
  }
}

const rl = createInterface({ input: process.stdin });
rl.on("line", (line: string) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg: Record<string, unknown>;
  try {
    msg = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    sendError(null, -32700, "JSON 解析失败");
    return;
  }
  try {
    handle(msg);
  } catch (e) {
    sendError((msg as { id?: unknown }).id ?? null, -32603, `内部错误: ${(e as Error).message}`);
  }
});

const stats = gw.stats();
console.error(
  `MediaForge mcp ready — image ${stats.image.actions} / video ${stats.video.actions} / audio ${stats.audio.actions} actions`,
);
