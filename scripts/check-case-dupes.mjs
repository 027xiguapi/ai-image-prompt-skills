#!/usr/bin/env node
/**
 * 检查「无正文案例」与「有正文案例」是否存在近似图（dhash 汉明距离）。
 * 用途：能用近似图复用正文的，就不用另写描述。
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");
const CASES = JSON.parse(readFileSync(join(repoRoot, "references", "cases", "index.json"), "utf8"));

async function dhash(file) {
  const { data } = await sharp(join(repoRoot, "references", file))
    .resize(9, 8, { fit: "fill" })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let bits = "";
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      bits += data[y * 9 + x] > data[y * 9 + x + 1] ? "1" : "0";
    }
  }
  return bits;
}

const hashed = [];
for (const item of CASES.items) {
  try {
    hashed.push({ item, hash: await dhash(item.file) });
  } catch {
    hashed.push({ item, hash: null });
  }
}

const withPrompt = hashed.filter((h) => h.hash && (h.item.prompt ?? "").trim());
const without = hashed.filter((h) => h.hash && !(h.item.prompt ?? "").trim());

const dist = (a, b) => {
  let n = 0;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) n += 1;
  return n;
};

let reused = 0;
const matches = [];
for (const w of without) {
  let best = { d: 99, src: null };
  for (const p of withPrompt) {
    const d = dist(w.hash, p.hash);
    if (d < best.d) best = { d, src: p };
  }
  if (best.d <= 4) {
    reused += 1;
    matches.push({ code: w.item.id, from: best.src.item.id, d: best.d, title: w.item.title });
  }
}

console.log(
  JSON.stringify(
    {
      total: CASES.items.length,
      withPrompt: withPrompt.length,
      without: without.length,
      nearDuplicateCovered: reused,
      ratio: `${Math.round((reused / without.length) * 100)}%`,
      sample: matches.slice(0, 8),
    },
    null,
    2,
  ),
);
