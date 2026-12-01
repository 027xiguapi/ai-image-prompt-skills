// 解析 PicoTrex/Awesome-Nano-Banana-images 的 README，抽出案例（标题/作者/图/提示词）
// 输出：out/picotrex-cases.json
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const md = readFileSync(join(root, "out", "upstream", "picotrex.md"), "utf8");
const blocks = md.split(/^###\s+/m).slice(1);

const cases = [];
for (const block of blocks) {
  const head = block.split("\n")[0].trim();
  const m = head.match(/^(?:例|案例|Example)\s*(\d+)[:：]\s*(.+)$/i);
  if (!m) continue;
  const no = Number(m[1]);
  const rawTitle = m[2];
  const title = rawTitle.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/（?by\s*\[[^\]]*\][^）)]*）?/g, "").trim();
  const author = (block.match(/by\s*\[?@?([A-Za-z0-9_]+)\]?/)?.[1] ?? "").trim();
  const imgs = [...block.matchAll(/<img[^>]*src="(images\/[^"]+)"[^>]*alt="([^"]*)"/g)].map((x) => ({ src: x[1], alt: x[2] }));
  const prompt = block.match(/```[a-z]*\n([\s\S]*?)```/)?.[1]?.trim() ?? "";
  if (!imgs.length) continue;
  const outputs = imgs.filter((i) => /output/i.test(i.src) || /输出/.test(i.alt));
  const inputs = imgs.filter((i) => !outputs.includes(i));
  cases.push({ no, title, author, inputs, outputs: outputs.length ? outputs : inputs, prompt });
}

writeFileSync(join(root, "out", "picotrex-cases.json"), JSON.stringify(cases, null, 1), "utf8");
const outCount = cases.reduce((n, c) => n + c.outputs.length, 0);
console.log(`案例 ${cases.length} 个，输出图 ${outCount} 张，有提示词 ${cases.filter((c) => c.prompt).length} 条`);
console.log(`前 3 例：`);
for (const c of cases.slice(0, 3)) console.log(`  #${c.no} ${c.title} · ${c.author} · ${c.outputs.map((o) => o.src).join(", ")}`);
