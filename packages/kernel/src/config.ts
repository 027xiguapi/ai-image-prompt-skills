/**
 * 配置：把"用哪个执行器"变成数据。
 * 查找顺序：显式路径 → MEDIAFORGE_CONFIG → ./mediaforge.config.json → 仅 mock。
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import type { Domain } from "./types.ts";
import type { MediaExecutor, HttpExecutorConfig } from "./executors/index.ts";
import { HttpExecutor, MockExecutor, ExecutorError } from "./executors/index.ts";

export type ExecutorConfig =
  | { type: "mock"; id?: string }
  | ({ type: "http" } & HttpExecutorConfig);

export interface MediaForgeConfig {
  executors?: ExecutorConfig[];
  defaults?: {
    rawImageTarget?: string;
    timeoutMs?: number;
  };
}

export interface LoadedConfig {
  config: MediaForgeConfig;
  source: string;
  warnings: string[];
}

export function loadConfig(explicitPath?: string): LoadedConfig {
  const warnings: string[] = [];
  const candidate = explicitPath ?? process.env.MEDIAFORGE_CONFIG ?? resolve(process.cwd(), "mediaforge.config.json");

  if (!existsSync(/* turbopackIgnore: true */ candidate)) {
    if (explicitPath) warnings.push(`配置文件不存在: ${explicitPath}，回退到 mock`);
    return { config: { executors: [{ type: "mock" }] }, source: "default", warnings };
  }

  try {
    const raw = JSON.parse(readFileSync(/* turbopackIgnore: true */ candidate, "utf8")) as MediaForgeConfig;
    if (!raw.executors || raw.executors.length === 0) {
      warnings.push("配置里没有 executors，回退到 mock");
      return { config: { executors: [{ type: "mock" }] }, source: candidate, warnings };
    }
    return { config: raw, source: candidate, warnings };
  } catch (e) {
    warnings.push(`配置解析失败: ${(e as Error).message}，回退到 mock`);
    return { config: { executors: [{ type: "mock" }] }, source: candidate, warnings };
  }
}

/** 支持 "env:VAR"，避免把密钥写进配置文件 */
function resolveSecret(value?: string): string | undefined {
  if (!value) return undefined;
  if (value.startsWith("env:")) {
    const key = value.slice(4);
    const env = process.env[key];
    if (!env) throw new ExecutorError("MISSING_SECRET", `环境变量 ${key} 未设置`);
    return env;
  }
  return value;
}

export function buildExecutors(config: MediaForgeConfig): { executors: MediaExecutor[]; errors: string[] } {
  const executors: MediaExecutor[] = [];
  const errors: string[] = [];

  for (const entry of config.executors ?? []) {
    try {
      if (entry.type === "mock") {
        const mock = new MockExecutor();
        if (entry.id) mock.id = entry.id;
        executors.push(mock);
      } else if (entry.type === "http") {
        executors.push(new HttpExecutor({ ...entry, apiKey: resolveSecret(entry.apiKey) }));
      } else {
        errors.push(`未知执行器类型: ${(entry as { type?: string }).type}`);
      }
    } catch (e) {
      const message = e instanceof ExecutorError ? `${e.code}: ${e.message}` : (e as Error).message;
      errors.push(`执行器 ${(entry as { id?: string }).id ?? entry.type} 初始化失败: ${message}`);
    }
  }

  return { executors, errors };
}

export type { Domain };
