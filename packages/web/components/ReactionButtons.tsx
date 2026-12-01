"use client";

import { toggleReaction, useReaction } from "@/lib/reactions";

/**
 * 图片卡片的点赞 / 收藏按钮，纯前端本地持久化（localStorage）。
 * kind + id 组成唯一键，三个页面（首页/图库/台帐）共用同一份状态。
 */
export function ReactionButtons({ kind, id }: { kind: string; id: string }) {
  const state = useReaction(kind, id);
  return (
    <>
      <button
        className={`actbtn react${state.like ? " liked" : ""}`}
        aria-pressed={state.like}
        title={state.like ? "取消点赞" : "点赞"}
        onClick={(ev) => {
          ev.stopPropagation();
          toggleReaction(kind, id, "like");
        }}
      >
        {state.like ? "♥" : "♡"} 赞
      </button>
      <button
        className={`actbtn react${state.fav ? " faved" : ""}`}
        aria-pressed={state.fav}
        title={state.fav ? "取消收藏" : "收藏"}
        onClick={(ev) => {
          ev.stopPropagation();
          toggleReaction(kind, id, "fav");
        }}
      >
        {state.fav ? "★" : "☆"} 收藏
      </button>
    </>
  );
}
