/**
 * 执行入口：唯一会发请求的地方。
 * compose() 保持纯函数，只想要 payload 的调用方不会误触发计费。
 */
import type { ModelPayload, SemanticInstruction } from "./types.ts";
import type { ExecutionResult, MediaExecutor } from "./executors/index.ts";
import { ExecutorRouter, ExecutorError } from "./executors/index.ts";

export interface ExecuteOptions {
  router?: ExecutorRouter;
  executors?: MediaExecutor[];
  timeoutMs?: number;
}

export interface ExecuteOutcome {
  ok: boolean;
  executorId?: string;
  execution?: ExecutionResult;
  error?: { code: string; message: string };
}

export async function executePayload(payload: ModelPayload, options: ExecuteOptions = {}): Promise<ExecuteOutcome> {
  const router = options.router ?? new ExecutorRouter(options.executors ?? []);

  let executor: MediaExecutor;
  try {
    executor = router.require(payload.domain, payload.target);
  } catch (e) {
    const err = e as ExecutorError;
    return { ok: false, error: { code: err.code ?? "NO_EXECUTOR", message: err.message } };
  }

  try {
    const execution = await executor.execute(payload, { timeoutMs: options.timeoutMs });
    return { ok: true, executorId: executor.id, execution };
  } catch (e) {
    const err = e as ExecutorError;
    return { ok: false, executorId: executor.id, error: { code: err.code ?? "EXECUTION_FAILED", message: err.message } };
  }
}

export type { SemanticInstruction };
