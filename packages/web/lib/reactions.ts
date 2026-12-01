"use client";

import { useSyncExternalStore } from "react";

/**
 * 点赞 / 收藏的浏览器本地状态。
 * 灵感库条目（版式/模板/样张）不是 gallery 资产，不适合写进 sha256 台账，
 * 因此用户偏好存在 localStorage，按「来源 + 编号」区分，三个页面共用同一份状态。
 */
export type Reaction = { like: boolean; fav: boolean };

const PREFIX = "mf:react:";
const EMPTY: Reaction = { like: false, fav: false };
const cache = new Map<string, Reaction>();
const listeners = new Set<() => void>();

export function reactionKey(kind: string, id: string): string {
  return `${PREFIX}${kind}:${id}`;
}

function read(key: string): Reaction {
  const cached = cache.get(key);
  if (cached) return cached;
  let value: Reaction = EMPTY;
  try {
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(key);
      if (raw) value = { ...EMPTY, ...(JSON.parse(raw) as Partial<Reaction>) };
    }
  } catch {
    /* localStorage 被禁用时退化为内存态 */
  }
  cache.set(key, value);
  return value;
}

function notify(): void {
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** 切换点赞(like)或收藏(fav)，持久化并通知所有订阅组件 */
export function toggleReaction(kind: string, id: string, field: keyof Reaction): void {
  const key = reactionKey(kind, id);
  const current = read(key);
  const next: Reaction = { ...current, [field]: !current[field] };
  cache.set(key, next);
  try {
    window.localStorage.setItem(key, JSON.stringify(next));
  } catch {
    /* 忽略写入失败 */
  }
  notify();
}

/** 跨标签页同步 */
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key?.startsWith(PREFIX)) {
      cache.clear();
      notify();
    }
  });
}

export function useReaction(kind: string, id: string): Reaction {
  const key = reactionKey(kind, id);
  return useSyncExternalStore(
    subscribe,
    () => read(key),
    () => EMPTY,
  );
}
