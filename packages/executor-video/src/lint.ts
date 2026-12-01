/**
 * 分镜体检：渲染之前先把「注定难看」的稿子拦下来。
 *
 * 只管硬指标（字数、条目数、页数、版式节奏），不管审美；
 * 但正是这些硬指标决定了一页会不会挤成墙、字幕会不会跑出画面。
 */
import type { Storyboard, Scene } from "./storyboard.ts";
import { estimateDuration } from "./storyboard.ts";

export type LintLevel = "error" | "warn";

export interface LintIssue {
  level: LintLevel;
  code: string;
  sceneId?: string;
  message: string;
}

export interface LintOptions {
  maxScenes?: number;
  /** 单页口播字数上限（中文按字算） */
  maxNarrationChars?: number;
  /** 单页条目上限 */
  maxBullets?: number;
  /** 标题字数上限 */
  maxTitleChars?: number;
  /** 全片时长上限（秒），超过说明该拆集 */
  maxDurationSec?: number;
}

const DEFAULTS: Required<LintOptions> = {
  maxScenes: 12,
  maxNarrationChars: 60,
  maxBullets: 6,
  maxTitleChars: 16,
  maxDurationSec: 120,
};

export function charCount(text: string | undefined): number {
  return [...String(text ?? "").replace(/\s/g, "")].length;
}

export interface StoryboardStats {
  scenes: number;
  chars: number;
  estimatedDurationSec: number;
  avgCharsPerScene: number;
  longestScene?: { id: string; chars: number };
}

export function storyboardStats(board: Storyboard): StoryboardStats {
  const chars = board.scenes.reduce((sum, s) => sum + charCount(s.narration), 0);
  const longest = board.scenes.reduce<Scene | undefined>(
    (best, s) => (!best || charCount(s.narration) > charCount(best.narration) ? s : best),
    undefined,
  );
  return {
    scenes: board.scenes.length,
    chars,
    estimatedDurationSec: Number(board.scenes.reduce((sum, s) => sum + estimateDuration(s.narration), 0).toFixed(1)),
    avgCharsPerScene: board.scenes.length ? Math.round(chars / board.scenes.length) : 0,
    longestScene: longest ? { id: longest.id, chars: charCount(longest.narration) } : undefined,
  };
}

export function lintStoryboard(board: Storyboard, options: LintOptions = {}): LintIssue[] {
  const opts = { ...DEFAULTS, ...options };
  const issues: LintIssue[] = [];

  if (board.scenes.length === 0) {
    issues.push({ level: "error", code: "NO_SCENES", message: "分镜里没有任何一页，检查 ## 分页或 scenes 数组" });
    return issues;
  }
  if (board.scenes.length > opts.maxScenes) {
    issues.push({
      level: "warn",
      code: "TOO_MANY_SCENES",
      message: `${board.scenes.length} 页超过建议上限 ${opts.maxScenes} 页：每页都要写画面，拆成两集更好维护`,
    });
  }

  for (const scene of board.scenes) {
    const where = scene.id || scene.title || "未命名页";
    const chars = charCount(scene.narration);
    if (chars === 0) {
      issues.push({ level: "warn", code: "EMPTY_NARRATION", sceneId: scene.id, message: `${where} 没有口播，这一页会静音且没有字幕` });
    } else if (chars > opts.maxNarrationChars) {
      issues.push({
        level: "warn",
        code: "LONG_NARRATION",
        sceneId: scene.id,
        message: `${where} 口播 ${chars} 字（建议 ≤${opts.maxNarrationChars}）：念得急、字幕也会挤，拆成两页`,
      });
    }
    if (charCount(scene.title) > opts.maxTitleChars) {
      issues.push({
        level: "warn",
        code: "LONG_TITLE",
        sceneId: scene.id,
        message: `${where} 标题 ${charCount(scene.title)} 字（建议 ≤${opts.maxTitleChars}）：会被压字号或折行`,
      });
    }
    if (scene.bullets && scene.bullets.length > opts.maxBullets) {
      issues.push({
        level: "warn",
        code: "TOO_MANY_BULLETS",
        sceneId: scene.id,
        message: `${where} 有 ${scene.bullets.length} 条（建议 ≤${opts.maxBullets}）：渲染只取前 6 条，后面的会被丢掉`,
      });
    }
    if (scene.formula && charCount(scene.formula) > 18) {
      issues.push({
        level: "warn",
        code: "LONG_FORMULA",
        sceneId: scene.id,
        message: `${where} 公式 ${charCount(scene.formula)} 字符（建议 ≤18）：框会撑出画面，拆成「公式页 + 推导页」`,
      });
    }
    if (scene.steps && scene.steps.length > 5) {
      issues.push({
        level: "warn",
        code: "TOO_MANY_STEPS",
        sceneId: scene.id,
        message: `${where} 有 ${scene.steps.length} 步（建议 ≤5）：第 6 步起不会渲染`,
      });
    }
    for (const [side, column] of [
      ["左栏", scene.left],
      ["右栏", scene.right],
    ] as const) {
      if (column && column.items.length > 5) {
        issues.push({
          level: "warn",
          code: "TOO_MANY_COLUMN_ITEMS",
          sceneId: scene.id,
          message: `${where} ${side} ${column.items.length} 条（建议 ≤5）：卡片会溢出`,
        });
      }
    }
  }

  // 连续三页以上同版式 = PPT 感，换一页版式就能救；一段连续只报一次，别刷屏
  let runStart = 0;
  for (let i = 1; i <= board.scenes.length; i++) {
    const same = i < board.scenes.length && board.scenes[i].kind === board.scenes[runStart].kind;
    if (same) continue;
    const runLength = i - runStart;
    if (runLength >= 3 && board.scenes[runStart].kind !== "title") {
      issues.push({
        level: "warn",
        code: "MONOTONE_PAGES",
        sceneId: board.scenes[runStart].id,
        message: `第 ${runStart + 1}～${i} 页连续 ${runLength} 页都是 ${board.scenes[runStart].kind}：换一页版式（公式 / 流程 / 引文）会更有节奏`,
      });
    }
    runStart = i;
  }

  const stats = storyboardStats(board);
  if (stats.estimatedDurationSec > opts.maxDurationSec) {
    issues.push({
      level: "warn",
      code: "LONG_VIDEO",
      message: `估算时长 ${stats.estimatedDurationSec}s 超过 ${opts.maxDurationSec}s：竖屏建议 30～60s，横屏 60～120s`,
    });
  }

  return issues;
}

export function formatIssues(issues: LintIssue[]): string {
  if (issues.length === 0) return "分镜体检通过：没有发现问题。";
  return issues
    .map((issue) => `${issue.level === "error" ? "✗" : "!"} [${issue.code}] ${issue.message}`)
    .join("\n");
}
