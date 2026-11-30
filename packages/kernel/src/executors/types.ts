/**
 * 执行器抽象（媒体无关）。
 *
 * 编排产 payload，执行器把 payload 变成图片 / 视频 / 音频。
 * 执行器不认识编号，也不参与规则判定。
 */
import type { Domain, ModelPayload } from "../types.ts";

export type MediaType = "image" | "video" | "audio";

export interface GeneratedAsset {
  media: MediaType;
  url?: string;
  b64?: string;
  mime?: string;
  /** Mock 与矢量类执行器返回 svg，便于本地直接看 */
  svg?: string;
  /** 纯文本结果（字幕、转写、任务 ID） */
  text?: string;
}

export interface ExecutionResult {
  executor: string;
  assets: GeneratedAsset[];
  latencyMs: number;
  raw?: unknown;
}

export interface ExecuteContext {
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface MediaExecutor {
  id: string;
  accepts(domain: Domain, target: string): boolean;
  execute(payload: ModelPayload, ctx?: ExecuteContext): Promise<ExecutionResult>;
}

export class ExecutorError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ExecutorError";
    this.code = code;
  }
}
