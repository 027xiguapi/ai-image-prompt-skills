/**
 * 网关门面（仓库侧）：核心逻辑在 `core.ts`，这里只补两样仓库才有的东西。
 *
 *   1. 本机执行器：LocalImageExecutor（压缩 / 改尺寸 / 转格式 / 放大 / 抠图 / OCR）
 *      与 LocalVideoExecutor（白板讲解片：逐笔绘帧 + 配音 + ffmpeg 出片）
 *   2. 发布版本号与 SKILL bundle 目录：导出时写进 SKILL.md 与包内 bin
 *
 * SKILL 包内的 bundle 不走这条路径（它不 import 执行器），
 * 只 import `core.ts` + 内联 catalog，见 `skill-cli.ts`。
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { MediaExecutor } from "@mediaforge/kernel";
import { LocalImageExecutor } from "@mediaforge/executor-local";
import { LocalVideoExecutor } from "@mediaforge/executor-video";
import { createGatewayCore } from "./core.ts";
import type { Gateway, GatewayOptions } from "./core.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..", "..");

/** 根 package.json 的版本号；包内 bundle 用 esbuild define 注入同一份 */
export function releaseVersion(): string {
  try {
    const raw = JSON.parse(readFileSync(resolve(repoRoot, "package.json"), "utf8")) as { version?: string };
    return raw.version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

/** 构建产物：scripts/build-skill-bundle.mjs 生成的 bin/compose.mjs */
export function skillBundleDir(): string {
  return resolve(repoRoot, "dist", ".skill-bundle");
}

export function createGateway(options: GatewayOptions & { extraExecutors?: MediaExecutor[] } = {}): Gateway {
  const extra = options.extraExecutors ?? [new LocalImageExecutor(), new LocalVideoExecutor()];
  return createGatewayCore({
    ...options,
    extraExecutors: extra,
    version: options.version ?? releaseVersion(),
    bundleDir: options.bundleDir ?? skillBundleDir(),
  });
}

export type { Gateway, GatewayOptions, DomainEntry } from "./core.ts";
export { DOMAINS } from "./core.ts";
export type { Domain } from "@mediaforge/kernel";
export type { ComposeResult, ModelPayload, SearchHit, Selection } from "./core.ts";
export { releaseVersion as version, skillBundleDir as bundleDir };
