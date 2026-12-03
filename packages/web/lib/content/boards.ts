/**
 * 首页排行榜的维度与分类定义。
 *
 * 三个维度共用同一批条目（案例 / 模板 / 版式），只是排序口径不同：
 *   最新 = 收录顺序倒序；最热 = 站内复用次数；精选 = 编辑权重。
 * 分类是「虚拟栏目」：先按图库既有分类命中，再用关键词补一层，
 * 这样小红书、书札、二次元这类跨分类选题不用新建数据也能有榜。
 */

export type RankTab = "latest" | "hot" | "picks";

export type RankTabMeta = { key: RankTab; label: string; desc: string };

export const RANK_TABS: RankTabMeta[] = [
  { key: "latest", label: "最新", desc: "按收录顺序倒序，刚进库的先上" },
  { key: "hot", label: "最热", desc: "被站内二次创作复用最多的条目" },
  { key: "picks", label: "精选", desc: "原始 prompt 与结构参数齐全的优先" },
];

export type BoardCat = {
  key: string;
  label: string;
  /** 图库既有分类 key（案例、模板、版式三种命名混用，命中任意一个即可） */
  cats: string[];
  /** 跨分类选题的关键词：文案或标题命中就归入本榜，不要加 g 标志 */
  kw?: RegExp;
  /** chips 的悬停说明 */
  hint: string;
};

export const BOARD_CATS: BoardCat[] = [
  { key: "all", label: "全部", cats: [], hint: "三个栏目混排，按当前维度排序" },
  {
    key: "ecommerce",
    label: "电商",
    cats: ["product", "ecommerce"],
    kw: /电商|产品|主图|详情页|带货|商品包装/,
    hint: "白底主图、场景图、卖点标注、详情页",
  },
  {
    key: "sticker",
    label: "表情包",
    cats: ["sticker"],
    kw: /表情|贴纸|梗图|meme|emoji/i,
    hint: "九宫格表情、透明单体、角色一致性",
  },
  {
    key: "xiaohongshu",
    label: "小红书",
    cats: ["social"],
    kw: /小红书|信息流|笔记封面|爆款笔记|RED/,
    hint: "3:4 信息流封面、笔记配图、标题区写法",
  },
  {
    key: "book",
    label: "书札",
    cats: [],
    kw: /书|札/,
    hint: "书封、书摘、读书笔记与金句卡，按文案关键词归堆",
  },
  {
    key: "anime",
    label: "二次元",
    cats: ["illustration", "comic", "figurine"],
    kw: /动漫|二次元|番剧|日系|国漫|手办|角色设定|少女/,
    hint: "插画、漫画分镜、角色设定与手办",
  },
  { key: "poster", label: "海报", cats: ["magazine"], hint: "杂志封面、活动主视觉、电影海报" },
  { key: "handdrawn", label: "手绘", cats: ["handdrawn"], hint: "铅笔速写、针管线稿、钢笔淡彩" },
  { key: "photo", label: "照片", cats: ["photo"], hint: "老照片修复、换底、写实改造" },
];

/** 条目是否落在某个榜单分类里；text 传「标题 + 提示词 + 关键词」的合并文本 */
export function inBoardCat(cat: BoardCat, item: { cat: string; text: string }): boolean {
  if (cat.key === "all") return true;
  if (cat.cats.includes(item.cat)) return true;
  return cat.kw ? cat.kw.test(item.text) : false;
}
