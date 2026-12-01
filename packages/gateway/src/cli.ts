#!/usr/bin/env node
/**
 * 统一 CLI：三个域共用一套命令。
 *
 *   node packages/gateway/src/cli.ts domains
 *   node packages/gateway/src/cli.ts validate
 *   node packages/gateway/src/cli.ts list --domain video
 *   node packages/gateway/src/cli.ts build "B-01 | 手里握着奶茶" --target dsh-images
 *   node packages/gateway/src/cli.ts run "VB-02 | 镜头慢慢推近" --first ./frame.png --out out
 *   node packages/gateway/src/cli.ts search "把照片做成动漫短视频" --domain video
 *   node packages/gateway/src/cli.ts export --out dist
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Domain, Selection } from "@mediaforge/kernel";
import { Studio } from "@mediaforge/studio";
import { createGateway } from "./index.ts";
import {
  applyAssetFlags,
  extractFlag,
  joinArgv,
  parseDomain,
  parseSelection,
  print,
  splitSelectionFlags,
} from "./argv.ts";

const gw = createGateway();


function extOf(media: string, mime?: string): string {
  if (mime?.includes("svg")) return "svg";
  if (media === "image") {
    if (mime?.includes("jpeg")) return "jpg";
    if (mime?.includes("webp")) return "webp";
    if (mime?.includes("avif")) return "avif";
    return "png";
  }
  if (media === "video") return mime?.includes("webm") ? "webm" : "mp4";
  return mime?.includes("wav") ? "wav" : "mp3";
}

function writeAssets(outDir: string, assets: Array<Record<string, unknown>>): string[] {
  mkdirSync(outDir, { recursive: true });
  const files: string[] = [];
  assets.forEach((asset, index) => {
    const media = String(asset.media ?? "image");
    const mime = asset.mime as string | undefined;
    const base = join(outDir, `out-${index + 1}`);
    if (typeof asset.svg === "string") {
      const file = `${base}.svg`;
      writeFileSync(file, asset.svg, "utf8");
      files.push(file);
    } else if (typeof asset.b64 === "string") {
      const file = `${base}.${extOf(media, mime)}`;
      writeFileSync(file, Buffer.from(asset.b64, "base64"));
      files.push(file);
    } else if (typeof asset.url === "string") {
      files.push(asset.url);
    } else if (typeof asset.text === "string") {
      const file = `${base}.txt`;
      writeFileSync(file, asset.text, "utf8");
      files.push(file);
    }
  });
  return files;
}

async function main(argv: string[]): Promise<void> {
  const [command, ...rest] = argv;
  const text = joinArgv(rest);

  switch (command) {
    case "domains": {
      print({ domains: gw.domains, count: gw.entries.size });
      return;
    }

    case "validate": {
      const stats = gw.stats();
      const errors: Array<{ domain: Domain; errors: string[] }> = [];
      for (const [domain, entry] of gw.entries) {
        if (entry.catalog.loadErrors.length > 0) errors.push({ domain, errors: entry.catalog.loadErrors });
      }
      print({ ok: errors.length === 0, stats, errors });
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

    case "run": {
      const flags = splitSelectionFlags(text);
      const outFlag = extractFlag(flags.rest, "out");
      const cfgFlag = extractFlag(outFlag.rest, "config");
      const modeFlag = extractFlag(cfgFlag.rest, "mode");
      const fpsFlag = extractFlag(modeFlag.rest, "fps");
      const trFlag = extractFlag(fpsFlag.rest, "transition");
      const selection = applyAssetFlags(parseSelection(trFlag.rest), flags);

      const params: Record<string, unknown> = {};
      if (outFlag.value) params.outDir = outFlag.value;
      if (modeFlag.value) params.mode = modeFlag.value;
      if (fpsFlag.value) params.fps = Number(fpsFlag.value);
      // cut = 全硬切，0 = 不转场；其余按秒数
      if (trFlag.value) params.transitionSec = trFlag.value === "cut" ? 0 : Number(trFlag.value);

      const result = await gw.run(selection, {
        domain: parseDomain(flags.domain.value),
        configPath: cfgFlag.value,
        params,
      });

      const summary = {
        ok: result.ok,
        domain: result.domain,
        stage: result.stage,
        executor: result.executorId,
        action: result.compose?.ok ? result.compose.instruction?.action.id : undefined,
        styles: result.compose?.ok ? result.compose.instruction?.styles.map((s) => s.id) : undefined,
        warnings: result.warnings,
        error: result.error,
      };

      if (!result.ok) {
        print(summary);
        process.exitCode = 1;
        return;
      }

      const assets = ((result.execution as { assets?: Array<Record<string, unknown>> } | undefined)?.assets ?? []);
      const files = writeAssets(outFlag.value ?? "out", assets);
      print({ ...summary, latencyMs: (result.execution as { latencyMs?: number } | undefined)?.latencyMs, files });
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
            combo: [h.suggestion.actionId, ...(h.suggestion.styleIds ?? []), ...(h.suggestion.colorIds ?? []), h.suggestion.specId, h.suggestion.paramId]
              .filter(Boolean)
              .join(" "),
          })),
        });
      return;
    }

    case "studio": {
      const dirFlag = extractFlag(text, "dir");
      const studio = await Studio.open({ dir: dirFlag.value ?? "studio" });
      print(await studio.manifest());
      return;
    }

    case "gallery": {
      const dirFlag = extractFlag(text, "dir");
      const kindFlag = extractFlag(dirFlag.rest, "kind");
      const mediaFlag = extractFlag(kindFlag.rest, "media");
      const limitFlag = extractFlag(mediaFlag.rest, "limit");
      const studio = await Studio.open({ dir: dirFlag.value ?? "studio" });
      const entries = await studio.gallery({
        ...(kindFlag.value ? { kind: kindFlag.value as "asset" | "canvas" | "snapshot" | "text" } : {}),
        ...(mediaFlag.value ? { media: mediaFlag.value as "image" | "video" | "audio" } : {}),
        limit: limitFlag.value ? Number(limitFlag.value) : 20,
      });
      print({
        count: entries.length,
        stats: await studio.stats(),
        entries: entries.map((e) => ({
          id: e.id,
          kind: e.kind,
          media: e.media,
          mime: e.mime,
          bytes: e.bytes,
          actionId: e.actionId ?? "-",
          parentId: e.parentId ?? "-",
          createdAt: e.createdAt,
          tags: e.tags ?? [],
        })),
      });
      return;
    }

    case "plan": {
      const fileFlag = extractFlag(text, "file");
      const path = fileFlag.value ?? text.trim();
      if (!path) {
        print('用法: plan ./timeline.json [--dir studio]');
        process.exitCode = 1;
        return;
      }
      const { readFileSync } = await import("node:fs");
      const timeline = JSON.parse(readFileSync(path, "utf8"));
      const dirFlag = extractFlag(text, "dir");
      const studio = await Studio.open({ dir: dirFlag.value ?? "studio" });
      print(studio.planSequence(timeline));
      return;
    }

    case "lint": {
      // 只体检不出片：稿子写完先跑一遍，比渲完 32 秒再发现问题便宜
      const asJson = /(^|\s)--json\b/.test(text);
      const cleaned = text.replace(/(^|\s)--json\b/, " ").replace(/\s+/g, " ").trim();
      const fileFlag = extractFlag(cleaned, "file");
      const modeFlag = extractFlag(fileFlag.rest, "mode");
      const path = fileFlag.value ?? modeFlag.rest.trim();
      if (!path) {
        print("用法: lint ./storyboard.md [--mode islands] [--json]");
        process.exitCode = 1;
        return;
      }
      const video = await import("@mediaforge/executor-video");
      const board = video.resolveMotion(video.applyMode(await video.loadStoryboard(path, undefined), video.normalizeMode(modeFlag.value)));
      const issues = video.lintStoryboard(board);
      const stats = video.storyboardStats(board);
      if (asJson) print({ ok: issues.every((i) => i.level !== "error"), stats, issues });
      else {
        process.stdout.write(`${video.formatIssues(issues)}\n`);
        process.stdout.write(
          `页数 ${stats.scenes} · 字数 ${stats.chars} · 估算 ${stats.estimatedDurationSec}s · 平均 ${stats.avgCharsPerScene} 字/页\n`,
        );
      }
      if (issues.some((issue) => issue.level === "error")) process.exitCode = 1;
      return;
    }

    case "export": {
      const outFlag = extractFlag(text, "out");
      const outDir = outFlag.value ?? "dist";
      const done = gw.exportAll(outDir);
      print({ ok: true, outDir, skills: done.map((d) => `${outDir}/skill-${d}`) });
      return;
    }

    default:
      print(`命令：domains | validate | list | build | run | lint | search | studio | gallery | plan | export`);
      print('示例：run "VB-02 | 镜头慢慢推近" --first ./frame.png --out out');
      process.exitCode = command ? 1 : 0;
  }
}

await main(process.argv.slice(2));
