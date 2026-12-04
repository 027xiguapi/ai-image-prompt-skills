"use client";

/** 灯箱的四层筛选：导演风格分类 + 场景 / 影片类型 / 情绪 + 关键词，条件之间取交集 */

import { useMemo, useState } from "react";
import {
  EMOTION_OPTIONS,
  GENRE_OPTIONS,
  LIGHTING_PRESETS,
  SCENE_OPTIONS,
  optionsInUse,
} from "@/lib/lighting";
import { RELIGHT_STILLS } from "@/lib/relight-stills";

export function useShowcaseFilters() {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [scene, setScene] = useState("");
  const [genre, setGenre] = useState("");
  const [emotion, setEmotion] = useState("");

  const q = query.trim().toLowerCase();
  const matches = useMemo(() => {
    const set = new Set<string>();
    for (const p of LIGHTING_PRESETS) {
      const okCategory = filter === "all" || RELIGHT_STILLS[p.id]?.categoryId === filter;
      const okScene = !scene || p.scenes.includes(scene);
      const okGenre = !genre || p.genres.includes(genre);
      const okEmotion = !emotion || p.emotions.includes(emotion);
      const s = RELIGHT_STILLS[p.id];
      // 搜索也覆盖导演 / 片名 / 分类，输「王家卫」「巴洛克」都能命中
      const hay = `${p.name}${p.en}${p.cue}${p.best}${p.scenes.join("")}${p.genres.join("")}${p.emotions.join("")}${
        s ? `${s.director}${s.directorEn}${s.film}${s.category}` : ""
      }`;
      const okText = !q || hay.toLowerCase().includes(q);
      if (okCategory && okScene && okGenre && okEmotion && okText) set.add(p.id);
    }
    return set;
  }, [filter, q, scene, genre, emotion]);

  const sceneOpts = useMemo(() => optionsInUse("scenes", SCENE_OPTIONS), []);
  const genreOpts = useMemo(() => optionsInUse("genres", GENRE_OPTIONS), []);
  const emotionOpts = useMemo(() => optionsInUse("emotions", EMOTION_OPTIONS), []);

  const hasFilter = Boolean(filter !== "all" || q || scene || genre || emotion);
  const resetFilters = () => {
    setFilter("all");
    setQuery("");
    setScene("");
    setGenre("");
    setEmotion("");
  };

  return {
    filter,
    setFilter,
    query,
    setQuery,
    scene,
    setScene,
    genre,
    setGenre,
    emotion,
    setEmotion,
    sceneOpts,
    genreOpts,
    emotionOpts,
    matches,
    shown: matches.size,
    hasFilter,
    resetFilters,
  };
}

export type ShowcaseFilters = ReturnType<typeof useShowcaseFilters>;
