// 案例图库去重：按 webp 文件内容 sha256 判重，每组保留一份，其余删文件并从 index.json 移除。
//   默认按内容去重；--dry 只出报告不落盘。
//   保留优先级：提示词更长 > 有来源链接 > 源更"原始"（nano-banana / gpt4o / gpt-image-2 / api-prompts ...）。
import { readFile, writeFile, unlink } from "node:fs/promises";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const REFS = path.join(ROOT, "references");
const IDX = path.join(REFS, "cases", "index.json");

const SRC_RANK = {
  "nano-banana": 0,
  gpt4o: 1,
  "gpt-image-2": 2,
  "api-prompts": 3,
  "banana-pro": 4,
  "nanobanana-pro": 5,
  "gpt-image-2-small": 6,
  baoyu: 7,
};

const opts = {
  dry: process.argv.includes("--dry"),
  near: process.argv.includes("--near"), // 近似判重：dHash 距离 <= 2 且 32x32 灰度 MAE < 2
};
const DRY = opts.dry;
const NEAR = opts.near;

const idx = JSON.parse(await readFile(IDX, "utf8"));
const items = idx.items;

/** 灰度签名：8x8 做两两预筛，32x32 做复核，一次解码出两份。 */
async function signature(file) {
  const { default: sharp } = await import("sharp");
  const src = await readFile(file);
  const px32 = await sharp(src).resize(32, 32, { fit: "fill" }).grayscale().raw().toBuffer();
  const px8 = await sharp(src).resize(8, 8, { fit: "fill" }).grayscale().raw().toBuffer();
  return { px32, px8 };
}

const mae = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
};

const groups = new Map();
const missing = [];
const sigs = [];

if (NEAR) {
  for (const it of items) {
    const file = path.join(REFS, it.file);
    if (!existsSync(file)) {
      missing.push(it.file);
      continue;
    }
    sigs.push({ it, ...(await signature(file)) });
  }
  // 并查集：视觉近似的条目并成一组
  const parent = sigs.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (i, j) => {
    const a = find(i);
    const b = find(j);
    if (a !== b) parent[b] = a;
  };
  for (let i = 0; i < sigs.length; i++) {
    for (let j = i + 1; j < sigs.length; j++) {
      if (mae(sigs[i].px8, sigs[j].px8) > 8) continue;
      if (mae(sigs[i].px32, sigs[j].px32) < 2) union(i, j);
    }
  }
  const buckets = new Map();
  sigs.forEach((s, i) => {
    const root = find(i);
    if (!buckets.has(root)) buckets.set(root, []);
    buckets.get(root).push(s.it);
  });
  for (const list of buckets.values()) groups.set(list[0].file, list);
} else {
  for (const it of items) {
    const file = path.join(REFS, it.file);
    if (!existsSync(file)) {
      missing.push(it.file);
      continue;
    }
    const buf = await readFile(file);
    const h = createHash("sha256").update(buf).digest("hex");
    if (!groups.has(h)) groups.set(h, []);
    groups.get(h).push(it);
  }
}

const score = (it) =>
  (it.prompt ? Math.min(String(it.prompt).length, 400) : 0) +
  (it.sourceUrl ? 60 : 0) +
  (it.title && !/^case-?\d/i.test(it.title) ? 40 : 0) +
  (it.author ? 20 : 0) -
  (SRC_RANK[it.source] ?? 9) * 10;

const kept = [];
const dropped = [];
for (const list of groups.values()) {
  if (list.length === 1) {
    kept.push(list[0]);
    continue;
  }
  const sorted = [...list].sort((a, b) => score(b) - score(a));
  kept.push(sorted[0]);
  for (const x of sorted.slice(1)) {
    dropped.push({ item: x, keeper: sorted[0] });
  }
}

const bySource = {};
const byCategory = {};
for (const it of kept) {
  bySource[it.source] = (bySource[it.source] || 0) + 1;
  byCategory[it.category] = (byCategory[it.category] || 0) + 1;
}

const next = {
  ...idx,
  note: `${idx.note || ""}`.trim(),
  count: kept.length,
  bySource,
  byCategory,
  items: kept,
};

const bytesSaved = dropped.reduce((n, d) => n + (d.item.kb || 0) * 1024, 0);
console.log(`条目 ${items.length} → ${kept.length}（删 ${dropped.length} 条，重复组 ${[...groups.values()].filter((g) => g.length > 1).length}）`);
console.log(`预计省下约 ${(bytesSaved / 1024 / 1024).toFixed(2)} MB；缺失文件 ${missing.length}`);
if (missing.length) console.log("缺失：", missing.slice(0, 10).join(", "));
const sample = dropped.slice(0, 8);
for (const d of sample) {
  console.log(`  保留 ${d.keeper.source}/${d.keeper.id}  ←  删 ${d.item.source}/${d.item.id} (${d.item.title || "-"})`);
}

if (DRY) {
  console.log("dry-run：未改动任何文件");
  process.exit(0);
}

for (const d of dropped) {
  const file = path.join(REFS, d.item.file);
  try {
    await unlink(file);
  } catch (e) {
    console.warn("删除失败", d.item.file, e.message);
  }
}
await writeFile(IDX, JSON.stringify(next, null, 2) + "\n", "utf8");
console.log(`已写回 ${path.relative(ROOT, IDX)}`);
