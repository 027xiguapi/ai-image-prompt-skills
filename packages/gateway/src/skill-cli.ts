#!/usr/bin/env node
/**
 * SKILL 包内 CLI：只读的编排入口。
 *
 * 与仓库 CLI 的差别只在「数据从哪来、能不能发请求」：
 *   - catalog 是构建时内联进来的快照（不读磁盘，装到哪都能跑）
 *   - 只留 domains / validate / list / build / search
 *   - run / plan / studio / gallery / export 一律拒绝：发请求和写盘只属于 MCP
 *
 * 代码来源仍是 core.ts + argv.ts，与仓库 CLI 同一份实现，不另写一套。
 */
declare const __MF_VERSION__: string;
declare const __MF_SHA__: string;

import type { Catalog, Domain } from "@mediaforge/kernel";
import { hydrateCatalog } from "@mediaforge/kernel";
import { createGatewayCore } from "./core.ts";
import {
  applyAssetFlags,
  extractFlag,
  joinArgv,
  parseDomain,
  parseSelection,
  print,
  splitSelectionFlags,
} from "./argv.ts";

// esbuild 在构建时把这个模块替换成内联的 catalog 快照（见 scripts/build-skill-bundle.mjs）
// @ts-expect-error —— 该模块只存在于 bundle 里
import { CATALOGS } from "#mediaforge-catalogs";

const loaded: Partial<Record<Domain, Catalog>> = {};
for (const plain of CATALOGS) loaded[plain.domain as Domain] = hydrateCatalog(plain);

const gw = createGatewayCore({ catalogs: loaded, extraExecutors: [] });

const VERSION = `${__MF_VERSION__}+${__MF_SHA__}`;

const USAGE = `MediaForge SKILL bundle ${VERSION}

只读编排入口，不联网、不写盘、不发请求。

  --version                     打印版本与构建指纹
  validate                      校验内联 catalog 结构与引用
  domains                       列出已加载的域
  list [--domain image]         列出动作与预设包
  build "B-01 | 描述" [--domain image|video|audio] [--target dsh-images] [--ref url] [--first f] [--last l]
  search "把照片做成动漫短视频" [--domain video] [--limit 3]

执行（run）不在这里：接 MCP 用 mediaforge_run，或回仓库跑 cli.ts run。`;

function main(argv: string[]): void {
  const [command, ...rest] = argv;
  const text = joinArgv(rest);

  switch (command) {
    case "--version":
    case "version": {
      print(VERSION);
      return;
    }

    case "domains": {
      print({ domains: gw.domains, count: gw.entries.size, version: VERSION });
      return;
    }

    case "validate": {
      const stats = gw.stats();
      const errors: Array<{ domain: Domain; errors: string[] }> = [];
      for (const [domain, entry] of gw.entries) {
        if (entry.catalog.loadErrors.length > 0) errors.push({ domain, errors: entry.catalog.loadErrors });
      }
      print({ ok: errors.length === 0, version: VERSION, stats, errors });
      if (errors.length > 0) process.exitCode = 1;
      return;
    }

    case "list": {
      const domain = parseDomain(extractFlag(text, "domain").value);
      for (const d of domain ? [domain] : gw.domains) {
        const entry = gw.entries.get(d);
        if (!entry) continue;
        print(`\n== ${d} ==`);
        for (const action of entry.catalog.actions.values()) print(`${action.id}  ${action.name}  ${action.zh}`);
        for (const bundle of entry.catalog.bundles.values()) print(`${bundle.id}  ${bundle.name}  ${bundle.zh}`);
      }
      return;
    }

    case "build": {
      const flags = splitSelectionFlags(text);
      const instrFlag = extractFlag(flags.rest, "instruction");
      const selection = applyAssetFlags(parseSelection(instrFlag.rest), flags);

      if (!selection.actionId && !selection.bundleId) {
        print('用法: build "B-01 S-012 | 补充描述" [--domain image|video|audio] [--target xxx] [--ref url] [--first f] [--last l]');
        process.exitCode = 1;
        return;
      }

      const result = gw.compose(selection, { domain: parseDomain(flags.domain.value) });
      if (!result.ok) {
        print(result);
        process.exitCode = 1;
        return;
      }
      print(instrFlag.value ? { instruction: result.instruction, payload: result.payload, warnings: result.warnings } : result.payload);
      return;
    }

    case "search": {
      const domainFlag = extractFlag(text, "domain");
      const limitFlag = extractFlag(domainFlag.rest, "limit");
      const query = limitFlag.rest.trim();
      if (!query) {
        print('用法: search "把照片做成动漫短视频" [--domain video] [--limit 3]');
        process.exitCode = 1;
        return;
      }
      const hits = gw.search(query, {
        domain: parseDomain(domainFlag.value),
        limit: limitFlag.value ? Number(limitFlag.value) : 3,
      });
      if (hits.length === 0) print({ query, hits: [], hint: "没有命中，换更具体的场景词或直接给编号" });
      else
        print({
          query,
          hits: hits.map((h) => ({
            domain: h.domain,
            score: h.score,
            reason: h.reason,
            combo: [h.suggestion.actionId, ...(h.suggestion.styleIds ?? []), h.suggestion.specId, h.suggestion.paramId]
              .filter(Boolean)
              .join(" "),
          })),
        });
      return;
    }

    case "run":
    case "studio":
    case "gallery":
    case "plan":
    case "export": {
      print({
        ok: false,
        code: "READ_ONLY_BUNDLE",
        message: `SKILL 包内 bundle 只做编排，不执行 "${command}"。发请求 / 写盘请接 MCP（mediaforge_run），或在仓库里跑 packages/gateway/src/cli.ts。`,
      });
      process.exitCode = 1;
      return;
    }

    default:
      print(USAGE);
      process.exitCode = command ? 1 : 0;
  }
}

main(process.argv.slice(2));
