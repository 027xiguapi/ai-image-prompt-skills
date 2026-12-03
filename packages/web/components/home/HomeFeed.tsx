"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Search } from "lucide-react";
import type { RankData, RankItem } from "@/lib/server/rankings";

type Sort = "reco" | "latest" | "hot" | "picks";

const SORTS: [Sort, string][] = [
  ["reco", "推荐"],
  ["latest", "最新"],
  ["hot", "最热"],
  ["picks", "精选"],
];

/** 推荐 = 精选与最新交错，精选在前，同一编号只出一次 */
function mix(a: RankItem[], b: RankItem[], limit: number): RankItem[] {
  const seen = new Set<string>();
  const out: RankItem[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    for (const item of [a[i], b[i]]) {
      if (!item || seen.has(item.code)) continue;
      seen.add(item.code);
      out.push(item);
    }
    if (out.length >= limit) break;
  }
  return out.slice(0, limit);
}

/** 4:3 兜底，避免比例字段缺失时卡片高度乱跳 */
function aspectOf(item: RankItem): string {
  const [w, h] = item.aspect.split(":");
  const nw = Number(w);
  const nh = Number(h);
  return nw > 0 && nh > 0 ? `${nw} / ${nh}` : "4 / 3";
}

export function HomeFeed({ data }: { data: RankData }) {
  const router = useRouter();
  const [sort, setSort] = useState<Sort>("reco");
  const [cat, setCat] = useState("all");
  const [q, setQ] = useState("");

  const items = sort === "reco" ? mix(data.boards.picks[cat] ?? [], data.boards.latest[cat] ?? [], 12) : data.boards[sort][cat] ?? [];
  const hotEmpty = sort === "hot" && data.reuseTotal === 0;

  return (
    <div className="wsfeed">
      <div className="wsfeed-head">
        <div className="wssorts" role="tablist" aria-label="内容排序">
          {SORTS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={sort === key}
              className={`wssort${sort === key ? " on" : ""}`}
              onClick={() => setSort(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <form
          className="wssearch"
          onSubmit={(e) => {
            e.preventDefault();
            const text = q.trim();
            router.push(`/library${text ? `?q=${encodeURIComponent(text)}` : ""}`);
          }}
        >
          <Search size={14} strokeWidth={1.8} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索案例、模板或编号" aria-label="搜索" />
        </form>
      </div>

      <div className="wscats" aria-label="内容分类">
        {data.cats.map((c) => (
          <button
            key={c.key}
            type="button"
            title={c.hint}
            aria-pressed={cat === c.key}
            className={`wscat${cat === c.key ? " on" : ""}`}
            onClick={() => setCat(c.key)}
          >
            {c.label}
            <i>{c.count}</i>
          </button>
        ))}
      </div>

      {hotEmpty && <p className="wsnote">站内还没有复用记录，热榜先按精选权重补位；有二次创作后会自动按次数重排。</p>}

      <div className="wsgrid">
        {items.map((it) => (
          <Link key={it.code} className="wscard" href={it.href} title={`${it.code} · ${it.title}`}>
            <span className="wscard-img">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={it.img} alt={`${it.code} ${it.title}`} loading="lazy" style={{ aspectRatio: aspectOf(it) }} />
              {sort === "hot" && it.rank <= 3 && <em className="wscard-badge">热门</em>}
            </span>
            <span className="wscard-title">{it.title}</span>
            <span className="wscard-desc">{it.meta}</span>
            <span className="wscard-meta">
              {it.code} · {it.catTitle}
            </span>
          </Link>
        ))}
        {!items.length && <div className="wsempty">这个分类暂时没有作品。</div>}
      </div>

      <div className="wsfeed-more">
        <Link href="/library">浏览全部 {data.poolSize} 条作品 →</Link>
      </div>
    </div>
  );
}
