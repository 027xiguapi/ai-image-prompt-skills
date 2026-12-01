/**
 * 白板讲解执行器测试：分镜解析、模式转换、帧渲染确定性。
 * 不联网、不跑 ffmpeg（编码留给端到端），跑法：
 *   node --test packages/executor-video/test/video.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderFrame } from "../src/frame.ts";
import { programFrame } from "../src/program.ts";
import { applyMode, normalizeMode, parseMarkdown, parseJson, storyboardFromNarration } from "../src/storyboard.ts";
import { normalizePalette, DEFAULT_PALETTE, isDark } from "../src/palette.ts";
import { wrapText, textWidth, fitSize } from "../src/layout.ts";

const MD = `---
title: 勾股定理
style: VS-010
voice: zh-CN-XiaoxiaoNeural
---

# 勾股定理：一眼看懂

## 开场｜title
> 三秒钟，说出一个你背过、却从来没真正看懂的公式。

## 三条边｜point
> 先画一个直角三角形。
- 两条直角边：a 和 b
- 一条斜边：c，永远最长

## 结论｜formula
> 于是就有了那个熟悉的式子。
formula: a² + b² = c²
note: 只对直角三角形成立
`;

const palette = normalizePalette({});

function frameInput(scene: ReturnType<typeof parseMarkdown>["scenes"][number], index = 0, mode: "single" | "program" | "islands" | "acts" = "single") {
  return {
    scene,
    index,
    total: 3,
    progress: 1,
    drawRatio: 0.55,
    caption: scene.narration,
    docTitle: "勾股定理",
    palette,
    width: 1080,
    height: 1920,
    subtitle: true,
    seed: 7,
    mode,
  } as const;
}

test("分镜：frontmatter、页标题、口播与版式", () => {
  const board = parseMarkdown(MD, "inline");
  // frontmatter 的 title 优先于正文 H1（它同时决定文件名）
  assert.equal(board.title, "勾股定理");
  assert.equal(board.styleId, "VS-010");
  assert.equal(board.voice, "zh-CN-XiaoxiaoNeural");
  assert.equal(board.scenes.length, 3);
  assert.equal(board.scenes[0].kind, "title");
  assert.equal(board.scenes[0].title, "开场");
  assert.equal(board.scenes[0].narration, "三秒钟，说出一个你背过、却从来没真正看懂的公式。");
  assert.deepEqual(board.scenes[1].bullets, ["两条直角边：a 和 b", "一条斜边：c，永远最长"]);
  assert.equal(board.scenes[2].kind, "formula");
  assert.equal(board.scenes[2].formula, "a² + b² = c²");
  assert.equal(board.scenes[2].note, "只对直角三角形成立");
});

test("分镜：JSON 与纯口播兜底", () => {
  const json = parseJson(
    JSON.stringify({ title: "T", scenes: [{ title: "一", narration: "第一句。", bullets: ["a"] }] }),
    "inline",
  );
  assert.equal(json.scenes.length, 1);
  assert.equal(json.scenes[0].kind, "point");

  // 短口播合成一页；超过 46 字才切页
  assert.equal(storyboardFromNarration("第一句话。第二句话。").scenes.length, 1);
  const long = storyboardFromNarration(
    "第一句话讲清楚这个概念的来历和背景，第二句话解释它到底在解决什么问题，第三句话给出一个能立刻上手的例子，第四句话提醒最容易踩的坑。",
  );
  assert.ok(long.scenes.length > 1);
  assert.equal(long.scenes[0].kind, "title");
  assert.equal(long.scenes[1].kind, "point");
});

test("模式：条目 ≥4 的页拆成双语义岛，其它模式不动结构", () => {
  const board = parseMarkdown(
    `## 对照｜point\n> 两边一起看。\n- 一\n- 二\n- 三\n- 四\n`,
    "inline",
  );
  const islands = applyMode(board, "islands");
  assert.equal(islands.scenes[0].kind, "islands");
  assert.deepEqual(islands.scenes[0].left?.items, ["一", "二"]);
  assert.deepEqual(islands.scenes[0].right?.items, ["三", "四"]);
  assert.equal(applyMode(board, "program").scenes[0].kind, "point");
  assert.equal(normalizeMode("程序动画"), "program");
  assert.equal(normalizeMode("双岛"), "islands");
  assert.equal(normalizeMode("随便什么"), "single");
});

test("排版：中文按 1em 估宽，断行不吃掉标点", () => {
  assert.equal(textWidth("中文", 40), 80);
  assert.ok(textWidth("abc", 40) < textWidth("中文", 40));
  const lines = wrapText("这是一句比较长的中文，需要在宽度不足的时候断成多行。", 40, 400);
  assert.ok(lines.length > 1);
  for (const line of lines) assert.ok(!/^[，。！？；：]/.test(line), `行首不应是标点: ${line}`);
  assert.equal(fitSize("短", 60, 400), 60);
  assert.ok(fitSize("很长很长很长很长很长很长的标题", 100, 300) < 100);
});

test("逐笔帧：同一输入两次渲染完全一致，且不含 NaN", () => {
  const board = parseMarkdown(MD, "inline");
  const a = renderFrame(frameInput(board.scenes[1], 1));
  const b = renderFrame(frameInput(board.scenes[1], 1));
  assert.equal(a, b);
  assert.ok(!a.includes("NaN"), "SVG 里不应出现 NaN");
  assert.ok(a.includes("先画一个直角三角形"), "口播应进字幕");
  assert.ok(a.includes("两条直角边"), "条目应进画面");
  assert.ok(a.startsWith("<svg"));
});

test("逐笔帧：进度 0 与 1 的画面不同（确实在逐笔出现）", () => {
  const board = parseMarkdown(MD, "inline");
  const start = renderFrame({ ...frameInput(board.scenes[1], 1), progress: 0 });
  const end = renderFrame({ ...frameInput(board.scenes[1], 1), progress: 1 });
  assert.notEqual(start, end);
  assert.ok(end.length > start.length);
});

test("程序动画帧：用卡片而不是笔迹，标题进画面", () => {
  const board = parseMarkdown(MD, "inline");
  const svg = programFrame(frameInput(board.scenes[1], 1, "program"));
  assert.ok(svg.includes("<rect"), "应有卡片底板");
  assert.ok(svg.includes("两条直角边"));
  assert.ok(svg.includes("程序动画"));
  assert.ok(!svg.includes("stroke-dasharray"), "程序动画不该有逐笔描线");
  assert.ok(!svg.includes("NaN"));
});

test("深色风格：字幕底板与纸底反色", () => {
  const dark = normalizePalette({ paper: "#101418", ink: "#e8edf2", accent: "#46d3a4" });
  assert.ok(isDark(dark.paper));
  assert.equal(isDark(DEFAULT_PALETTE.paper), false);
  const board = parseMarkdown(MD, "inline");
  const svg = renderFrame({ ...frameInput(board.scenes[1], 1), palette: dark });
  assert.ok(svg.includes("rgba(0,0,0,0.45)"), "深色底应使用深色字幕底板");
});
