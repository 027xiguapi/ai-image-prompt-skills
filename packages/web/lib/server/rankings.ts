/**
 * 排行榜的纯计算层：输入图库候选条目 + 站内复用计数，输出每个维度 / 分类的前 N 名。
 * 不读文件、不依赖框架，方便单测；数据装配在 lib/server/api.ts 里完成。
 */

import { BOARD_CATS, RANK_TABS, inBoardCat, type RankTab, type RankTabMeta } from "@/lib/content/boards";

export type RankSource = {
  code: string;
  kind: "ref" | "tpl" | "case";
  cat: string;
  catTitle: string;
  title: string;
  img: string;
  aspect: string;
  /** 提示词正文：案例是原始 prompt，模板是 template，版式是排版说明 */
  prompt: string;
  keywords: string[];
  /** 展示用来源：案例是采集仓库名，模板 / 版式是栏目名 */
  source: string;
  /** 站内复用计数的键，与 gallery 条目 params 里的 refCode / sourceFile 对齐 */
  usageKey: string;
  /** 案例是否已反推出结构参数（structure / light / palette 三项） */
  hasTpl: boolean;
  /** 收录顺序：越大越新 */
  seq: number;
};

export type RankItem = {
  code: string;
  title: string;
  img: string;
  aspect: string;
  catTitle: string;
  kind: RankSource["kind"];
  href: string;
  /** 卡片右侧的说明：收录来源 / 复用次数 / 精选理由 */
  meta: string;
  rank: number;
};

export type RankCat = { key: string; label: string; hint: string; count: number };

export type RankData = {
  tabs: RankTabMeta[];
  cats: RankCat[];
  boards: Record<RankTab, Record<string, RankItem[]>>;
  /** 热榜统计到的站内复用总次数；0 表示还没有复用样本 */
  reuseTotal: number;
  /** 参与排序的条目总数 */
  poolSize: number;
};

/** 每个榜单展示的条数 */
const PER_BOARD = 12;

/** 精选权重：全部来自条目自身的可核对属性，不引入外部指标 */
function pickScore(e: RankSource): number {
  let s = 0;
  if (e.img) s += 6;
  const len = e.prompt?.length ?? 0;
  if (len >= 120) s += 4;
  else if (len >= 40) s += 2;
  if (e.hasTpl) s += 3;
  if (e.keywords.length >= 2) s += 1;
  if (e.title.length >= 6 && e.title.length <= 24) s += 2;
  return s;
}

/** 精选理由：说清「为什么这条值得看」，不写空话 */
function pickReason(e: RankSource): string {
  const full = e.hasTpl && (e.prompt?.length ?? 0) >= 120;
  if (full) return "原始 prompt + 结构参数齐全，换主题即可复用";
  if (e.hasTpl) return "已反推成结构模板，光影与配色都写死了";
  if ((e.prompt?.length ?? 0) >= 120) return "给了完整原始 prompt，可直接改主体";
  if (e.kind === "ref") return "版式分区明确，适合从零搭封面";
  return "画面完整，适合当同款参考";
}

/** 按顺序取前 limit 条，同一来源最多 maxPerSource 条，避免整榜都是一家的图 */
function takeDiverse(list: RankSource[], limit: number, maxPerSource: number): RankSource[] {
  const out: RankSource[] = [];
  const seen = new Map<string, number>();
  for (const e of list) {
    const used = seen.get(e.source) ?? 0;
    if (used >= maxPerSource) continue;
    seen.set(e.source, used + 1);
    out.push(e);
    if (out.length >= limit) break;
  }
  return out;
}

export function buildRankings(src: RankSource[], usage: Map<string, number>): RankData {
  // 排行榜是「看得见的作品」：没有封面的模板不参与，避免榜单里全是文字占位
  const pool = src.filter((e) => e.img);

  const reuse = (e: RankSource): number => usage.get(e.usageKey) ?? 0;
  const reuseTotal = pool.reduce((sum, e) => sum + reuse(e), 0);

  const order: Record<RankTab, (a: RankSource, b: RankSource) => number> = {
    latest: (a, b) => b.seq - a.seq || a.code.localeCompare(b.code, "en"),
    hot: (a, b) => reuse(b) - reuse(a) || pickScore(b) - pickScore(a) || a.code.localeCompare(b.code, "en"),
    picks: (a, b) => pickScore(b) - pickScore(a) || b.seq - a.seq,
  };

  const maxPerSource: Record<RankTab, number> = { latest: Number.POSITIVE_INFINITY, hot: 3, picks: 2 };

  const toItem = (e: RankSource, rank: number, tab: RankTab): RankItem => ({
    code: e.code,
    title: e.title,
    img: e.img,
    aspect: e.aspect,
    catTitle: e.catTitle,
    kind: e.kind,
    href: `/library/${encodeURIComponent(e.code)}`,
    meta:
      tab === "hot"
        ? reuse(e) > 0
          ? `站内复用 ${reuse(e)} 次`
          : `收录来源 · ${e.source}`
        : tab === "picks"
          ? pickReason(e)
          : `新收录 · ${e.source}`,
    rank,
  });

  const cats: RankCat[] = BOARD_CATS.map((cat) => ({
    key: cat.key,
    label: cat.label,
    hint: cat.hint,
    count: pool.filter((e) => inBoardCat(cat, { cat: e.cat, text: `${e.title} ${e.prompt} ${e.keywords.join(" ")}` })).length,
  }));

  const boards = {} as Record<RankTab, Record<string, RankItem[]>>;
  for (const tab of RANK_TABS) {
    const tabKey = tab.key;
    boards[tabKey] = {};
    for (const cat of BOARD_CATS) {
      const hit = pool.filter((e) => inBoardCat(cat, { cat: e.cat, text: `${e.title} ${e.prompt} ${e.keywords.join(" ")}` }));
      hit.sort(order[tabKey]);
      boards[tabKey][cat.key] = takeDiverse(hit, PER_BOARD, maxPerSource[tabKey]).map((e, i) => toItem(e, i + 1, tabKey));
    }
  }

  return { tabs: RANK_TABS, cats, boards, reuseTotal, poolSize: pool.length };
}
