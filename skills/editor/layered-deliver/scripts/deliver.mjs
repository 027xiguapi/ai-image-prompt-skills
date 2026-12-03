#!/usr/bin/env node
/**
 * 分层交付 CLI（Phase 1）
 *
 * 输入：
 *   --doc       LayerDoc JSON
 *   --layers    逐层 PNG 目录，文件名可以是 <layerId>.png / <序号>-<层名>.png / <层名>.png
 *   --flat      整图预览 PNG（可选；没有会用分层合成图代替）
 *   --out       输出目录（必须不存在或为空；交付不覆盖）
 *   --formats   psd,svg,png,json（默认全开）
 *   --name      交付包名（默认取 doc.name）
 *   --version   版本名（默认时间戳）
 *
 * 用法（在仓库根目录）：
 *   node skills/editor/layered-deliver/scripts/deliver.mjs --doc design.json --layers layers --flat preview.png --out dist/deliver
 *
 * 安装到其他位置时用 MILKTEA_REPO 指向仓库根。
 */
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index < 0) return fallback;
  const value = process.argv[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`--${name} 缺少值`);
  return value;
}

function has(name) {
  return process.argv.includes(`--${name}`);
}

function safeStem(value) {
  return String(value ?? "")
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "") || "layer";
}

function findLayerFile(dir, node, index) {
  if (!exists(dir)) return undefined;
  const candidates = [
    `${node.id}.png`,
    `${String(index).padStart(2, "0")}-${safeStem(node.name)}.png`,
    `${safeStem(node.name)}.png`,
    `${index}.png`,
  ];
  for (const name of candidates) {
    const file = join(dir, name);
    if (exists(file) && statSync(file).isFile()) return file;
  }
  return undefined;
}

function exists(path) {
  try {
    statSync(path);
    return true;
  } catch {
    return false;
  }
}

function leaves(nodes, out = [], groups = []) {
  for (const node of nodes) {
    if (node.kind === "group") {
      leaves(node.children ?? [], out, [...groups, node.name]);
    } else {
      out.push({ node, groups });
    }
  }
  return out;
}

const docPath = arg("doc");
if (!docPath) {
  console.error("用法: node deliver.mjs --doc layerdoc.json --layers <dir> [--flat preview.png] --out <dir> [--formats psd,svg,png,json]");
  process.exit(2);
}

const doc = JSON.parse(readFileSync(resolve(docPath), "utf8"));

const layersDir = arg("layers");
const flatPath = arg("flat");
const outDir = arg("out");
if (!outDir) throw new Error("--out 必填");
const out = resolve(outDir);
if (exists(out) && readdirSync(out).length > 0 && !has("force")) {
  throw new Error(`目标目录非空，拒绝覆盖已交付版本：${out}（换一个版本目录，或加 --force）`);
}

const rasters = [];
if (layersDir) {
  const dir = resolve(layersDir);
  for (const [index, item] of leaves(doc.layers ?? []).entries()) {
    const file = findLayerFile(dir, item.node, index);
    if (!file) {
      console.warn(`[warn] 图层 ${item.node.id} (${item.node.name}) 没有 PNG，跳过`);
      continue;
    }
    rasters.push({
      layerId: item.node.id,
      data: readFileSync(file),
      left: item.node.bounds?.x ?? 0,
      top: item.node.bounds?.y ?? 0,
    });
  }
}

const formatsArg = arg("formats", "psd,svg,png,json");
const formats = formatsArg
  .split(",")
  .map((item) => item.trim())
  .filter(Boolean);

const apiBase = arg("api", process.env.MILKTEA_API ?? "").replace(/\/+$/, "");

mkdirSync(out, { recursive: true });

if (apiBase) {
  // 已安装 skill 的模式：调用运行中的工作台 API，不依赖仓库源码。
  const payload = {
    doc,
    rasters: rasters.map((raster) => ({
      layerId: raster.layerId,
      pngB64: Buffer.from(raster.data).toString("base64"),
      left: raster.left,
      top: raster.top,
    })),
    ...(flatPath ? { flatPngB64: readFileSync(resolve(flatPath)).toString("base64") } : {}),
    formats,
    ...(arg("name") ? { name: arg("name") } : {}),
    ...(arg("version") ? { version: arg("version") } : {}),
  };
  const response = await fetch(`${apiBase}/api/design/deliver`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`交付失败: ${body.error ?? `HTTP ${response.status}`}${body.code ? ` (${body.code})` : ""}`);
  }
  const zipResponse = await fetch(`${apiBase}/api/asset?id=${encodeURIComponent(body.entry.id)}&local=1`);
  if (!zipResponse.ok) throw new Error(`下载交付包失败: HTTP ${zipResponse.status}`);
  const zipName = `${body.manifest.package.baseName}.zip`;
  const zipPath = join(out, zipName);
  writeFileSync(zipPath, Buffer.from(await zipResponse.arrayBuffer()));
  writeFileSync(join(out, "manifest.json"), JSON.stringify(body.manifest, null, 2));
  console.log(
    JSON.stringify(
      {
        ok: body.manifest.checks.every((check) => check.result !== "fail"),
        mode: "api",
        out,
        zip: zipPath,
        entry: body.entry.id,
        checks: body.manifest.checks,
        layers: body.manifest.layers.length,
      },
      null,
      2,
    ),
  );
  process.exit(0);
}

const repo = process.env.MILKTEA_REPO
  ? resolve(process.env.MILKTEA_REPO)
  : resolve(here, "..", "..", "..", "..");
const modulePath = join(repo, "packages", "executor-local", "src", "index.ts");
if (!exists(modulePath)) {
  throw new Error(`找不到 ${modulePath}；安装到仓库外时请设置 MILKTEA_REPO=<仓库根> 或 --api <工作台地址>`);
}
const { deliver } = await import(pathToFileURL(modulePath).href);

const result = await deliver({
  doc,
  rasters,
  ...(flatPath ? { flat: readFileSync(resolve(flatPath)) } : {}),
  formats,
  ...(arg("name") ? { name: arg("name") } : {}),
  ...(arg("version") ? { version: arg("version") } : {}),
  strict: !has("no-strict"),
});

for (const [name, data] of Object.entries(result.files)) {
  const target = join(out, name);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, data);
}
const zipPath = join(out, `${result.manifest.package.baseName}.zip`);
writeFileSync(zipPath, result.zip);

console.log(
  JSON.stringify(
    {
      ok: result.ok,
      mode: "local",
      out,
      zip: zipPath,
      files: Object.keys(result.files),
      checks: result.manifest.checks,
      layers: result.manifest.layers.length,
    },
    null,
    2,
  ),
);
if (!result.ok) process.exit(1);
