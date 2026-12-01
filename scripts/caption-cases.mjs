#!/usr/bin/env node
/**
 * 给「上游没写 prompt」的案例补图片描述，产出 references/case-captions.json。
 *
 * 走任意 OpenAI 兼容的多模态端点（/chat/completions + image_url），配置全在环境变量里：
 *
 *   VISION_BASE_URL  例如 https://ark.cn-beijing.volces.com/api/v3 或 https://api.openai.com/v1
 *   VISION_API_KEY   对应 key
 *   VISION_MODEL     例如 doubao-seed-1-6-vision / gpt-4o-mini / qwen-vl-max
 *
 * 用法：
 *   node scripts/caption-cases.mjs --check          只报进度
 *   node scripts/caption-cases.mjs --limit 20       先跑 20 条看看质量
 *   node scripts/caption-cases.mjs                  跑完全部未完成的（断点续跑）
 *   node scripts/caption-cases.mjs --retry          重跑失败项
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");
const CACHE = join(repoRoot, "references", "case-captions.json");

const args = process.argv.slice(2);
const checkOnly = args.includes("--check");
const retry = args.includes("--retry");
const limitArg = args.indexOf("--limit");
const limit = limitArg > -1 ? Number(args[limitArg + 1]) : Infinity;
const concArg = args.indexOf("--concurrency");
const concurrency = concArg > -1 ? Number(args[concArg + 1]) : 4;

const BASE = (process.env.VISION_BASE_URL ?? "").replace(/\/$/, "");
const KEY = process.env.VISION_API_KEY ?? "";
const MODEL = process.env.VISION_MODEL ?? "";

const CASES = JSON.parse(readFileSync(join(repoRoot, "references", "cases", "index.json"), "utf8"));
const pending = CASES.items.filter((item) => !(item.prompt ?? "").trim());

const cache = existsSync(CACHE)
  ? JSON.parse(readFileSync(CACHE, "utf8"))
  : { version: 1, model: "", items: {} };

const done = Object.entries(cache.items).filter(([, v]) => v && v.prompt_zh).map(([k]) => k);
const todo = pending.filter((item) => {
  const c = cache.items[item.id];
  return retry ? !c || !c.prompt_zh : !c || !c.prompt_zh;
});

if (checkOnly) {
  console.log(
    JSON.stringify(
      {
        pending: pending.length,
        cached: done.length,
        remaining: todo.length,
        endpoint: BASE ? "已配置" : "未配置（VISION_BASE_URL 为空）",
        model: MODEL || "（未配置）",
        cache: "references/case-captions.json",
      },
      null,
      2,
    ),
  );
  process.exit(0);
}

if (!BASE || !KEY || !MODEL) {
  console.error("缺配置：需要 VISION_BASE_URL / VISION_API_KEY / VISION_MODEL 三个环境变量。");
  process.exit(1);
}

const SYSTEM = `你是视觉资产编目员。看一张设计作品图，输出严格的 JSON，不要解释：
{
  "subject": "画面主体是什么（一句话，含具体元素）",
  "style": "视觉风格（如 扁平插画 / 3D 渲染 / 摄影 / 手绘线稿 / 拼贴）",
  "composition": "构图与版式（如 居中主体+下方文字条 / 左右分栏 / 九宫格 / 满版）",
  "light": "光线特征",
  "palette": "主色与色彩倾向（如 暖橙+米白，低饱和）",
  "text": "画面上出现的文字（能读多少写多少，没有就空字符串）",
  "prompt_zh": "可直接用于重绘这张图的中文提示词，60-120 字，按「主体—构图—风格—色彩—光线—画幅」顺序写，不要出现『这张图』『类似』等指代词"
}`;

async function toDataUrl(file) {
  const buf = await sharp(join(repoRoot, "references", file))
    .resize(768, 768, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 80 })
    .toBuffer();
  return `data:image/jpeg;base64,${buf.toString("base64")}`;
}

async function caption(item) {
  const dataUrl = await toDataUrl(item.file);
  const res = await fetch(`${BASE}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${KEY}` },
    body: JSON.stringify({
      model: MODEL,
      temperature: 0.2,
      max_tokens: 600,
      messages: [
        { role: "system", content: SYSTEM },
        {
          role: "user",
          content: [
            { type: "text", text: `作品标题：${item.title}；分类：${item.category}；来源：${item.source}` },
            { type: "image_url", image_url: { url: dataUrl } },
          ],
        },
      ],
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 160)}`);
  const json = await res.json();
  const text = json.choices?.[0]?.message?.content ?? "";
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error(`返回不是 JSON：${text.slice(0, 120)}`);
  return JSON.parse(match[0]);
}

let okCount = 0;
let failCount = 0;
let cursor = 0;
const queue = todo.slice(0, limit);

async function worker(id) {
  while (cursor < queue.length) {
    const item = queue[cursor++];
    try {
      const out = await caption(item);
      cache.items[item.id] = { ...out, source: "vision", model: MODEL, file: item.file, title: item.title, category: item.category };
      okCount += 1;
      if (okCount % 10 === 0) {
        writeFileSync(CACHE, `${JSON.stringify(cache, null, 2)}\n`, "utf8");
        console.log(`进度 ${okCount}/${queue.length}（失败 ${failCount}）`);
      }
    } catch (err) {
      failCount += 1;
      cache.items[item.id] = { error: err.message, failedAt: new Date().toISOString(), file: item.file };
      console.log(`失败 ${item.id}：${err.message}`);
    }
  }
}

await Promise.all(Array.from({ length: Math.min(concurrency, queue.length || 1) }, (_, i) => worker(i)));

cache.model = MODEL;
cache.updatedAt = new Date().toISOString();
writeFileSync(CACHE, `${JSON.stringify(cache, null, 2)}\n`, "utf8");

console.log(
  JSON.stringify({ ok: true, requested: queue.length, success: okCount, failed: failCount, cached: todo.length - failCount, cache: "references/case-captions.json" }, null, 2),
);
