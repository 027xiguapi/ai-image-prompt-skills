/**
 * 网关：把三个领域模块组装成一个可调用的门面。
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
import { LocalImageExecutor } from "@mediaforge/executor-local";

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
    options?: { domain?: Domain; executors?: MediaExecutor[]; configPath?: string; timeoutMs?: number },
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

export function createGateway(): Gateway {
  const entries = new Map<Domain, DomainEntry>();

  for (const [module, dir] of [
    [imageModule, imageCatalogDir],
    [videoModule, videoCatalogDir],
    [audioModule, audioCatalogDir],
  ] as Array<[DomainModule, string]>) {
    entries.set(module.domain, { module, catalog: loadDomainCatalog(module, dir) });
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

  function compose(selection: Selection, options: { domain?: Domain } = {}): ComposeResult {
    const domain = options.domain ?? detect(selection);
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
  function search(query: string, options: { domain?: Domain; limit?: number } = {}): Array<SearchHit & { domain: Domain }> {
    const limit = options.limit ?? 3;
    const scoped = Boolean(options.domain);
    const scope = options.domain ? [options.domain] : DOMAINS;
    const bonus = scoped ? {} as Partial<Record<Domain, number>> : domainBonus(query);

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
    options: { domain?: Domain; executors?: MediaExecutor[]; configPath?: string; timeoutMs?: number } = {},
  ) {
    const composed = compose(selection, { domain: options.domain });
    const warnings = composed.warnings ?? [];

    if (!composed.ok || !composed.payload) {
      return { ok: false, stage: "compose" as const, compose: composed, error: composed.errors[0], warnings };
    }

    let executors = options.executors;
    if (!executors) {
      const loaded = loadConfig(options.configPath);
      const built = buildExecutors(loaded.config);
      // 本地图像工具（压缩 / 改尺寸 / 转格式 / 放大 / 抠图 / OCR）不联网，永远可用，
      // 排在配置的执行器前面：只接受 target=local，不会抢走模型请求。
      executors = [new LocalImageExecutor(), ...built.executors];
      if (built.errors.length > 0) {
        for (const message of built.errors) warnings.push({ level: "warn", code: "CONFIG_ERROR", message });
      }
    }

    const outcome = await executePayload(composed.payload, { executors, timeoutMs: options.timeoutMs });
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
        rules: c.rules.length,
        loadErrors: c.loadErrors.length,
      };
    }
    return out;
  }

  return { entries, domains: DOMAINS, detect, compose, search, run, exportAll, stats };
}

export type { ComposeResult, ModelPayload, SearchHit, Selection };
