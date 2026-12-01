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

const ID_RE = /(?:^|[^A-Za-z0-9])((?:VSP|VK|VB|VA|VS|VP|ASP|AK|AB|AU|AV|AP|SP|K|B|A|S|P)-\d{1,3})/g;
const DOMAIN_RE = /^image|video|audio$/;

const gw = createGateway();

function print(value: unknown): void {
  console.log(typeof value === "string" ? value : JSON.stringify(value, null, 2));
}

function extractFlag(text: string, name: string): { value?: string; rest: string } {
  const re = new RegExp(`--${name}(?:=|\\s+)(\\S+)`);
  const match = text.match(re);
  if (!match) return { rest: text };
  return { value: match[1], rest: text.replace(re, " ").replace(/\s+/g, " ").trim() };
}

function parseDomain(value?: string): Domain | undefined {
  if (!value) return undefined;
  return DOMAIN_RE.test(value) ? (value as Domain) : undefined;
}

function parseSelection(text: string): Selection {
  const [head, ...tail] = text.split("|");
  const ids: string[] = [];
  for (const m of head.matchAll(ID_RE)) ids.push(m[1].toUpperCase());

  return {
    actionId: ids.find((i) => /^VA-|^AU-|^A-/.test(i)),
    styleIds: ids.filter((i) => /^VS-|^AV-|^S-/.test(i)),
    specId: ids.find((i) => /^VSP-|^ASP-|^SP-/.test(i)),
    paramId: ids.find((i) => /^VP-|^AP-|^P-/.test(i)),
    constraintIds: ids.filter((i) => /^VK-|^AK-|^K-/.test(i)),
    bundleId: ids.find((i) => /^VB-|^AB-|^B-/.test(i)),
    customPrompt: tail.join("|").trim() || undefined,
  };
}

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
  const text = rest.join(" ").trim();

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
      const domainFlag = extractFlag(text, "domain");
      const targetFlag = extractFlag(domainFlag.rest, "target");
      const refFlag = extractFlag(targetFlag.rest, "ref");
      const firstFlag = extractFlag(refFlag.rest, "first");
      const lastFlag = extractFlag(firstFlag.rest, "last");
      const audioFlag = extractFlag(lastFlag.rest, "audio");
      const instrFlag = extractFlag(audioFlag.rest, "instruction");
      const selection = parseSelection(instrFlag.rest);

      if (refFlag.value) selection.referenceImage = refFlag.value;
      if (firstFlag.value) selection.firstFrame = firstFlag.value;
      if (lastFlag.value) selection.lastFrame = lastFlag.value;
      if (audioFlag.value) selection.referenceAudio = audioFlag.value;
      if (targetFlag.value) selection.target = targetFlag.value;

      if (!selection.actionId && !selection.bundleId) {
        print('用法: build "B-01 S-012 | 补充描述" [--domain image|video|audio] [--target xxx] [--ref url] [--first f] [--last l]');
        process.exitCode = 1;
        return;
      }

      const result = gw.compose(selection, { domain: parseDomain(domainFlag.value) });
      if (!result.ok) {
        print(result);
        process.exitCode = 1;
        return;
      }
      print(instrFlag.value ? { instruction: result.instruction, payload: result.payload, warnings: result.warnings } : result.payload);
      return;
    }

    case "run": {
      const domainFlag = extractFlag(text, "domain");
      const targetFlag = extractFlag(domainFlag.rest, "target");
      const refFlag = extractFlag(targetFlag.rest, "ref");
      const firstFlag = extractFlag(refFlag.rest, "first");
      const lastFlag = extractFlag(firstFlag.rest, "last");
      const audioFlag = extractFlag(lastFlag.rest, "audio");
      const outFlag = extractFlag(audioFlag.rest, "out");
      const cfgFlag = extractFlag(outFlag.rest, "config");
      const selection = parseSelection(cfgFlag.rest);

      if (refFlag.value) selection.referenceImage = refFlag.value;
      if (firstFlag.value) selection.firstFrame = firstFlag.value;
      if (lastFlag.value) selection.lastFrame = lastFlag.value;
      if (audioFlag.value) selection.referenceAudio = audioFlag.value;
      if (targetFlag.value) selection.target = targetFlag.value;

      const result = await gw.run(selection, {
        domain: parseDomain(domainFlag.value),
        configPath: cfgFlag.value,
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
            combo: [h.suggestion.actionId, ...(h.suggestion.styleIds ?? []), h.suggestion.specId, h.suggestion.paramId]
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

    case "export": {
      const outFlag = extractFlag(text, "out");
      const outDir = outFlag.value ?? "dist";
      const done = gw.exportAll(outDir);
      print({ ok: true, outDir, skills: done.map((d) => `${outDir}/skill-${d}`) });
      return;
    }

    default:
      print(`命令：domains | validate | list | build | run | search | studio | gallery | plan | export`);
      print('示例：run "VB-02 | 镜头慢慢推近" --first ./frame.png --out out');
      process.exitCode = command ? 1 : 0;
  }
}

await main(process.argv.slice(2));
