/**
 * 网关核心：把三个领域模块组装成一个可调用的门面。
 *
 * 与 `index.ts` 的区别只有一处：这里**不 import 执行器实现**，
 * 执行器由调用方注入。原因是一个 bundle 只能装纯编排代码——
 * executor-local 带着 sharp / tesseract 原生模块，一进来 skill 包就变成半个运行时。
 *
 * - 仓库 / MCP / 工作台：`index.ts` 注入 LocalImageExecutor
 * - SKILL 包内 bundle：注入空数组，只留 compose / validate / search
 *
 * 域内不认识别的域；域间不知道彼此存在。唯一知道"一共有几种媒体"的地方是这里。
 */
import type {
  Catalog,
  ComposeResult,
  Domain,
  DomainModule,
  ModelPayload,
  SearchHit,
  Selection,
} from "@mediaforge/kernel";
import {
  buildExecutors,
  composeWithDomain,
  executePayload,
  exportSkill,
  loadConfig,
  loadDomainCatalog,
  search as searchCatalog,
} from "@mediaforge/kernel";
import type { MediaExecutor } from "@mediaforge/kernel";

import { imageModule, imageCatalogDir } from "@mediaforge/domain-image";
import { videoModule, videoCatalogDir } from "@mediaforge/domain-video";
import { audioModule, audioCatalogDir } from "@mediaforge/domain-audio";

export interface DomainEntry {
  module: DomainModule;
  catalog: Catalog;
}

export const DOMAINS: Domain[] = ["image", "video", "audio"];

/** 域级关键词加权：只在全域检索时生效，避免"视频需求"被图片域以兜底分顶上来 */
const DOMAIN_HINTS: Array<{ domain: Domain; re: RegExp; weight: number }> = [
  { domain: "video", re: /短视频|视频|vlog|镜头|运镜|转场|片头|动画片|\bmv\b/i, weight: 8 },
  { domain: "audio", re: /配音|语音|朗读|念出来|bgm|背景音乐|旁白|降噪|音色|口播|tts|声音克隆/i, weight: 8 },
  { domain: "image", re: /图片|照片|封面|头像|海报|插画|抠图|线稿|表情包|壁纸|自拍/i, weight: 8 },
];

/** 强媒体词：命中且只有唯一域命中时，直接硬路由，避免"转成视频"被判成图生图 */
const STRONG_HINTS: Array<{ domain: Domain; re: RegExp }> = [
  { domain: "video", re: /短视频|视频|运镜|转场|片头|vlog|动起来|首尾帧|帧率/i },
  { domain: "audio", re: /配音|语音|朗读|旁白|bgm|背景音乐|音色|降噪|口播|朗读|有声书|音乐/i },
  { domain: "image", re: /抠图|去背景|线稿|封面|头像|海报|插画|表情包|壁纸|超分|白底/i },
];

function strongDomains(query: string): Domain[] {
  return STRONG_HINTS.filter((h) => h.re.test(query)).map((h) => h.domain);
}

function domainBonus(query: string): Partial<Record<Domain, number>> {
  const bonus: Partial<Record<Domain, number>> = {};
  for (const hint of DOMAIN_HINTS) {
    if (hint.re.test(query)) bonus[hint.domain] = (bonus[hint.domain] ?? 0) + hint.weight;
  }
  return bonus;
}

function knownIds(catalog: Catalog): Set<string> {
  return new Set<string>([
    ...catalog.actions.keys(),
    ...catalog.styles.keys(),
    ...catalog.specs.keys(),
    ...catalog.params.keys(),
    ...catalog.constraints.keys(),
    ...catalog.bundles.keys(),
    ...catalog.colors.keys(),
  ]);
}

function selectionIds(selection: Selection): string[] {
  return [
    selection.actionId,
    selection.specId,
    selection.paramId,
    selection.bundleId,
    ...(selection.styleIds ?? []),
    ...(selection.constraintIds ?? []),
    ...(selection.colorIds ?? []),
  ].filter((x): x is string => Boolean(x));
}

export interface Gateway {
  entries: Map<Domain, DomainEntry>;
  domains: Domain[];
  detect(selection: Selection): Domain | null;
  compose(selection: Selection, options?: { domain?: Domain }): ComposeResult;
  search(query: string, options?: { domain?: Domain; limit?: number }): Array<SearchHit & { domain: Domain }>;
  run(
    selection: Selection,
    options?: {
      domain?: Domain;
      executors?: MediaExecutor[];
      configPath?: string;
      timeoutMs?: number;
      params?: Record<string, unknown>;
    },
  ): Promise<{
    ok: boolean;
    domain?: Domain;
    stage?: "compose" | "execute";
    compose?: ComposeResult;
    payload?: ModelPayload;
    executorId?: string;
    execution?: unknown;
    error?: { code: string; message: string };
    warnings: UnknownWarnings;
  }>;
  exportAll(outDir: string): Domain[];
  stats(): Record<Domain, Record<string, number>>;
}

type UnknownWarnings = ComposeResult["warnings"];

export interface GatewayOptions {
  /** 预加载的 catalog；缺省则从各域包目录读 JSON */
  catalogs?: Partial<Record<Domain, Catalog>>;
  /** 额外执行器（仓库侧注入 LocalImageExecutor；bundle 里传空） */
  extraExecutors?: MediaExecutor[];
  /** 导出 SKILL 包时写入的版本号；缺省不写死版本 */
  version?: string;
  /** bundle 目录（内含 bin/compose.mjs）；SKILL 包会把它拷进去 */
  bundleDir?: string;
}

export function createGatewayCore(options: GatewayOptions = {}): Gateway {
  const entries = new Map<Domain, DomainEntry>();

  for (const [module, dir] of [
    [imageModule, imageCatalogDir],
    [videoModule, videoCatalogDir],
    [audioModule, audioCatalogDir],
  ] as Array<[DomainModule, string]>) {
    const preloaded = options.catalogs?.[module.domain];
    entries.set(module.domain, { module, catalog: preloaded ?? loadDomainCatalog(module, dir) });
  }

  function detect(selection: Selection): Domain | null {
    if (selection.domain && entries.has(selection.domain)) return selection.domain;

    const ids = selectionIds(selection);
    if (ids.length === 0) return null;

    for (const [domain, entry] of entries) {
      const known = knownIds(entry.catalog);
      if (ids.some((id) => known.has(id))) return domain;
    }
    return null;
  }

  function compose(selection: Selection, opts: { domain?: Domain } = {}): ComposeResult {
    const domain = opts.domain ?? detect(selection);
    if (!domain) {
      return {
        ok: false,
        errors: [
          {
            level: "error",
            code: "DOMAIN_UNKNOWN",
            message: "无法从编号判断媒体域，请显式指定 image / video / audio，或给出正确的动作编号",
          },
        ],
        warnings: [],
      };
    }
    const entry = entries.get(domain);
    if (!entry) {
      return {
        ok: false,
        errors: [{ level: "error", code: "DOMAIN_UNKNOWN", message: `未知媒体域 ${domain}` }],
        warnings: [],
      };
    }
    return composeWithDomain(entry.module, entry.catalog, selection);
  }

  /**
   * 全域检索不是"把三个域的结果拼起来"：那会把无关域也顶上来。
   * 策略：域关键词加权 → 只保留最高分域（并列容差 4 分）→ 无有效信号时返回空。
   */
  function search(query: string, opts: { domain?: Domain; limit?: number } = {}): Array<SearchHit & { domain: Domain }> {
    const limit = opts.limit ?? 3;
    const scoped = Boolean(opts.domain);
    const scope = opts.domain ? [opts.domain] : DOMAINS;
    const bonus = scoped ? ({} as Partial<Record<Domain, number>>) : domainBonus(query);

    const perDomain = new Map<Domain, Array<SearchHit & { domain: Domain }>>();
    for (const domain of scope) {
      const entry = entries.get(domain);
      if (!entry) continue;
      const hits = searchCatalog(entry.catalog, query, limit).map((hit) => ({ ...hit, domain }));
      if (hits.length > 0 && bonus[domain]) hits[0] = { ...hits[0], score: hits[0].score + (bonus[domain] ?? 0) };
      if (hits.length > 0) perDomain.set(domain, hits);
    }

    if (scoped) {
      return [...perDomain.values()].flat();
    }

    // 硬路由：查询里只有一个域的强媒体词，而这个域确实有候选，就只给它
    const strong = strongDomains(query);
    if (strong.length === 1) {
      const hits = perDomain.get(strong[0]);
      if (hits && hits.length > 0) return hits;
    }

    const tops = [...perDomain.entries()].map(([domain, hits]) => ({ domain, score: hits[0]?.score ?? 0 }));
    if (tops.length === 0) return [];

    const max = Math.max(...tops.map((t) => t.score));
    // 没有任何域关键词信号、且排名只是兜底分时，不给推荐
    if (max < 45 && Object.keys(bonus).length === 0) return [];

    const kept = tops.filter((t) => t.score >= max - 4).map((t) => t.domain);
    const out: Array<SearchHit & { domain: Domain }> = [];
    for (const domain of kept) out.push(...(perDomain.get(domain) ?? []));
    return out.sort((a, b) => b.score - a.score);
  }

  async function run(
    selection: Selection,
    opts: {
      domain?: Domain;
      executors?: MediaExecutor[];
      configPath?: string;
      timeoutMs?: number;
      /** 执行期参数覆盖：输出目录、画面模式等只影响执行、不影响编号语义的字段 */
      params?: Record<string, unknown>;
    } = {},
  ) {
    const composed = compose(selection, { domain: opts.domain });
    const warnings = composed.warnings ?? [];

    if (!composed.ok || !composed.payload) {
      return { ok: false, stage: "compose" as const, compose: composed, error: composed.errors[0], warnings };
    }
    if (opts.params && Object.keys(opts.params).length > 0) {
      composed.payload.params = { ...composed.payload.params, ...opts.params };
    }

    let executors = opts.executors;
    if (!executors) {
      const loaded = loadConfig(opts.configPath);
      const built = buildExecutors(loaded.config);
      // 额外执行器（本地图像工具）不联网、不花钱，排在配置的执行器前面：
      // 只接受 target=local，不会抢走模型请求。
      executors = [...(options.extraExecutors ?? []), ...built.executors];
      if (built.errors.length > 0) {
        for (const message of built.errors) warnings.push({ level: "warn", code: "CONFIG_ERROR", message });
      }
    }

    const outcome = await executePayload(composed.payload, { executors, timeoutMs: opts.timeoutMs });
    return {
      ok: outcome.ok,
      domain: composed.payload.domain,
      stage: "execute" as const,
      compose: composed,
      payload: composed.payload,
      executorId: outcome.executorId,
      execution: outcome.execution,
      error: outcome.error,
      warnings,
    };
  }

  function exportAll(outDir: string): Domain[] {
    const done: Domain[] = [];
    for (const domain of DOMAINS) {
      const entry = entries.get(domain);
      if (!entry) continue;
      exportSkill({
        outDir: `${outDir}/skill-${domain}`,
        catalog: entry.catalog,
        module: entry.module,
        ...(options.version ? { version: options.version } : {}),
        ...(options.bundleDir ? { bundleDir: options.bundleDir } : {}),
      });
      done.push(domain);
    }
    return done;
  }

  function stats(): Record<Domain, Record<string, number>> {
    const out = {} as Record<Domain, Record<string, number>>;
    for (const domain of DOMAINS) {
      const entry = entries.get(domain);
      if (!entry) continue;
      const c = entry.catalog;
      out[domain] = {
        actions: c.actions.size,
        styles: c.styles.size,
        specs: c.specs.size,
        params: c.params.size,
        constraints: c.constraints.size,
        bundles: c.bundles.size,
        colors: c.colors.size,
        rules: c.rules.length,
        loadErrors: c.loadErrors.length,
      };
    }
    return out;
  }

  return { entries, domains: DOMAINS, detect, compose, search, run, exportAll, stats };
}

export type { ComposeResult, ModelPayload, SearchHit, Selection };
