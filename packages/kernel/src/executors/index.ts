/**
 * 执行器路由：按媒体 + 目标挑第一个可用执行器。
 * 没有执行器就明确报错，不返回空资产。
 */
import type { Domain } from "../types.ts";
import type { MediaExecutor } from "./types.ts";
import { ExecutorError } from "./types.ts";
import { MockExecutor } from "./mock.ts";
import { HttpExecutor } from "./http.ts";

export { MockExecutor, HttpExecutor, ExecutorError };
export type { MediaExecutor, ExecutionResult, GeneratedAsset, ExecuteContext, MediaType } from "./types.ts";
export type { HttpExecutorConfig } from "./http.ts";

export class ExecutorRouter {
  executors: MediaExecutor[];

  constructor(executors: MediaExecutor[]) {
    // mock 永远排最后：只有真没有可用执行器时才兜底
    this.executors = [...executors].sort((a, b) => Number(a.id === "mock") - Number(b.id === "mock"));
  }

  pick(domain: Domain, target: string): MediaExecutor | undefined {
    return this.executors.find((e) => e.accepts(domain, target));
  }

  require(domain: Domain, target: string): MediaExecutor {
    const executor = this.pick(domain, target);
    if (!executor) throw new ExecutorError("NO_EXECUTOR", `没有能承载 ${domain} → ${target} 的执行器`);
    return executor;
  }

  describe(domains: Domain[]): Array<{ id: string; accepts: Record<string, boolean> }> {
    return this.executors.map((e) => ({
      id: e.id,
      accepts: Object.fromEntries(domains.map((d) => [d, e.accepts(d, "generic")])),
    }));
  }
}
