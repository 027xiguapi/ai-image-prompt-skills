/**
 * 检索：自然语言 → 候选编号组合。
 *
 * 推荐可以模糊，执行必须精确。提示表（hints.json）数据驱动，
 * 不同领域的动作关键词、规格推断、参数推断各放各的。
 */
import type { Catalog, SearchHit, Selection, ActionItem, StyleItem, ColorItem, ItemBase } from "./types.ts";
import { findRule } from "./catalog.ts";

function tokenize(query: string): string[] {
  const parts = query
    .toLowerCase()
    .split(/[\s,，、。;；|/]+/)
    .filter((p) => p.length > 0);
  const out = new Set<string>();
  for (const part of parts) {
    out.add(part);
    if (/[\u4e00-\u9fa5]/.test(part)) {
      for (let i = 0; i + 1 < part.length; i++) out.add(part.slice(i, i + 2));
    }
  }
  return [...out];
}

function scoreItem(item: ItemBase, tokens: string[]): { score: number; hits: string[] } {
  const name = (item.name ?? "").toLowerCase();
  const zh = (item.zh ?? "").toLowerCase();
  const en = (item.en ?? "").toLowerCase();
  const tags = (item.tags ?? []).map((t) => t.toLowerCase());
  const extra = [
    (item as { promptZh?: string }).promptZh,
    (item as { promptEn?: string }).promptEn,
    (item as { quoteZh?: string }).quoteZh,
    (item as { quoteEn?: string }).quoteEn,
  ]
    .filter(Boolean)
    .map((s) => String(s).toLowerCase());
  let score = 0;
  const hits: string[] = [];

  for (const token of tokens) {
    // 2 字中文片段的子串命中很容易误伤（"张图""一条"），只给很低的分
    const weight = token.length >= 3 ? 3 : 1;
    if (tags.some((t) => t.includes(token))) {
      score += weight + 2;
      hits.push(token);
      continue;
    }
    if (name.includes(token) || zh.includes(token) || en.includes(token) || extra.some((s) => s.includes(token))) {
      score += weight;
      hits.push(token);
    }
  }
  return { score, hits: [...new Set(hits)] };
}

function safeMatch(pattern: string, text: string): boolean {
  try {
    return new RegExp(pattern, "i").test(text);
  } catch {
    return false;
  }
}

function pickAction(catalog: Catalog, tokens: string[], query: string): { action?: ActionItem; hits: string[] } {
  // 显式动作关键词优先，避免被"生成"类动作抢走
  for (const rule of catalog.hints.actionRules ?? []) {
    if (!safeMatch(rule.pattern, query)) continue;
    const action = catalog.actions.get(rule.id);
    if (action) return { action, hits: [rule.id] };
  }

  let best: ActionItem | undefined;
  let bestScore = -1;
  let bestHits: string[] = [];
  for (const action of catalog.actions.values()) {
    const { score, hits } = scoreItem(action, tokens);
    if (score > bestScore) {
      bestScore = score;
      best = action;
      bestHits = hits;
    }
  }
  // 只有 1 分说明只是弱子串命中，不足以当作动作命中
  if (bestScore < 2) return { action: undefined, hits: [] };
  return { action: best, hits: bestHits };
}

function pickStyles(catalog: Catalog, tokens: string[], action: ActionItem): Array<{ style: StyleItem; score: number }> {
  if (!action.allows.style) return [];
  const ranked = [...catalog.styles.values()]
    .map((style) => ({ style, ...scoreItem(style, tokens) }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);

  if (ranked.length === 0) return [];
  const top = ranked[0];
  const picked: Array<{ style: StyleItem; score: number }> = [{ style: top.style, score: top.score }];
  const second = ranked[1];
  if (second && second.score >= top.score * 0.9 && second.style.family !== top.style.family) {
    picked.push({ style: second.style, score: second.score });
  }
  return picked;
}

function pickColors(catalog: Catalog, tokens: string[], action: ActionItem): ColorItem[] {
  if (!action.allows.color) return [];
  return [...catalog.colors.values()]
    .map((color) => ({ color, ...scoreItem(color, tokens) }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map((c) => c.color);
}

export function search(catalog: Catalog, query: string, limit = 3): SearchHit[] {
  const normalized = query.trim();
  if (!normalized) return [];
  const tokens = tokenize(normalized);

  const { action, hits: actionHits } = pickAction(catalog, tokens, normalized);
  const hits: SearchHit[] = [];

  if (!action) {
    // 没有动作就无法给建议；返回空比返回瞎猜好
    return hits;
  }

  const styles = pickStyles(catalog, tokens, action);
  const colors = pickColors(catalog, tokens, action);
  const specId = (catalog.hints.specHints ?? []).find((h) => safeMatch(h.pattern, normalized))?.id;
  const paramId =
    (catalog.hints.paramHints ?? []).find((h) => safeMatch(h.pattern, normalized))?.id ?? catalog.hints.defaultParam;
  const constraintIds = (catalog.hints.constraintHints ?? [])
    .filter((h) => safeMatch(h.pattern, normalized))
    .map((h) => h.id);

  const suggestion: Selection = {
    domain: catalog.domain,
    actionId: action.id,
    styleIds: styles.map((s) => s.style.id),
    colorIds: colors.map((c) => c.id),
    specId,
    paramId: action.allows.param ? paramId : undefined,
    constraintIds: action.allows.constraint && constraintIds.length > 0 ? constraintIds : undefined,
    customPrompt: normalized,
  };

  const reason: string[] = [`动作命中 ${action.id}（${action.name}）`];
  if (styles.length > 0) reason.push(`风格匹配 ${styles.map((s) => `${s.style.id} ${s.style.name}`).join("、")}`);
  if (colors.length > 0) reason.push(`配色匹配 ${colors.map((c) => `${c.id} ${c.zh}`).join("、")}`);
  if (specId) reason.push(`按场景推断规格 ${specId}`);
  if (actionHits.length > 0) reason.push(`关键词：${actionHits.join(" / ")}`);

  // 动作真被关键词命中才算推荐；只靠"第一个动作"兜底的组合要压低，否则每个域都能凑出一条
  const seed = actionHits.length > 0 ? 55 : 28;
  const baseScore = Math.min(100, seed + styles.reduce((sum, s) => sum + s.score, 0) * 4);

  hits.push({ score: baseScore, reason: reason.join("；"), suggestion, action, styles: styles.map((s) => s.style) });

  // 备选：换风格，动作不变
  if (action.allows.style) {
    for (const style of [...catalog.styles.values()].filter((s) => !styles.some((p) => p.style.id === s.id)).slice(0, Math.max(0, limit - 1))) {
      hits.push({
        score: Math.max(10, baseScore - 20),
        reason: `备选风格 ${style.id}（${style.name}）；${style.zh}`,
        suggestion: { ...suggestion, styleIds: [style.id] },
        action,
        styles: [style],
      });
    }
  }

  return hits.slice(0, limit);
}

export { findRule };
