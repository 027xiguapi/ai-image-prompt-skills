/**
 * 内容栏目的分类元数据：slug、中文名、一句「为什么这个分类值得看」。
 * 案例库与提示词库共用，避免两个页面各写一份标题。
 */

export type CatMeta = { key: string; label: string; desc: string };

/** 案例库的九个分类，顺序按转化价值排 */
export const CASE_CATS: CatMeta[] = [
  { key: "photo", label: "照片改造", desc: "老照片修复上色、黑白转彩、证件照换底——最容易被搜到，也最容易立刻用上的一类。" },
  { key: "handdrawn", label: "手绘插画", desc: "铅笔速写、针管线稿、钢笔淡彩。头像、配图、文创都能用，重点是保住「媒介痕迹」。" },
  { key: "magazine", label: "杂志海报", desc: "时尚刊封面、电影海报、音乐节主视觉。版式感最强，适合活动与品牌物料。" },
  { key: "knowledge", label: "知识图解", desc: "金字塔、流程、对比、中心发散。把一篇文章压成一张图，考的是信息分层。" },
  { key: "figurine", label: "3D 手办", desc: "盲盒公仔、等比例手办、黏土人。材质与棚拍光写对了，质感才立得住。" },
  { key: "sticker", label: "表情包", desc: "九宫格、透明单体、动图关键帧。一套九张要的是角色统一，不是单张好看。" },
  { key: "illustration", label: "插画", desc: "水彩、厚涂、国风、扁平。风格跨度最大的一类，先选媒介再选题材。" },
  { key: "product", label: "电商产品", desc: "白底主图、场景图、卖点标注、材质特写。交付标准明确，翻车点也明确。" },
  { key: "comic", label: "漫画分镜", desc: "四格、条漫、整页日漫。角色一致性靠角色卡 + 参考图，不靠反复抽卡。" },
];

/** 版式参考的五个分类 → URL slug 加 ref- 前缀，避免和模板分类撞名 */
export const REF_CATS: CatMeta[] = [
  { key: "social", label: "社媒卡", desc: "3:4 信息流封面，标题区与主图区的比例是成败关键。" },
  { key: "infographic", label: "信息图", desc: "知识型长图，先分层再选图形，文字要逐条给位置。" },
  { key: "comic", label: "漫画分镜", desc: "分格版式与镜头语言，格子数决定叙事节奏。" },
  { key: "ip", label: "IP 设计", desc: "角色三视图、定位卡、表情体系，一致性优先。" },
  { key: "ecommerce", label: "电商版式", desc: "主图、多角度、卖点标注的固定骨架，换产品不换结构。" },
];

/** 提示词模板的九个分类，key 与图库 category 一致 */
export const TPL_CATS: CatMeta[] = [
  { key: "photo", label: "照片类", desc: "修复、换底、改造，提示词短、约束硬。" },
  { key: "handdrawn", label: "手绘类", desc: "纸、笔、力度写清楚，才不是滤镜。" },
  { key: "magazine", label: "杂志海报", desc: "版式分区 + 光影 + 文字层级，三段齐全才稳。" },
  { key: "knowledge", label: "知识图解", desc: "一图一层意思，三层封顶。" },
  { key: "figurine", label: "3D 手办", desc: "PVC、树脂、亚克力底座，材质词决定贵不贵。" },
  { key: "sticker", label: "表情包", desc: "角色锚定 + 情绪清单，逐张出再拼版。" },
  { key: "illustration", label: "插画", desc: "媒介先行，风格词不超过三个。" },
  { key: "product", label: "产品图", desc: "白底还原、场景可信、卖点字清。" },
  { key: "comic", label: "漫画", desc: "角色卡逐字重复，镜头一格一句。" },
];

export const CASE_CAT_KEYS = CASE_CATS.map((c) => c.key);

/** 分类最相关的一篇教程：栏目页、条目详情页共用，避免各写一份映射 */
const TUTORIAL_BY_CAT: Record<string, string> = {
  social: "ai-xiaohongshu-cover",
  ecommerce: "ai-ecommerce-main-image",
  product: "ai-ecommerce-main-image",
  magazine: "ai-poster-prompt-structure",
  knowledge: "ai-knowledge-infographic",
  figurine: "ai-figurine-3d",
  comic: "ai-comic-storyboard",
  sticker: "ai-sticker-set",
  handdrawn: "ai-handdrawn-avatar",
  photo: "ai-img2img-keep-product",
  illustration: "ai-poster-prompt-structure",
  infographic: "ai-knowledge-infographic",
  ip: "ai-comic-storyboard",
};

export function tutorialSlugFor(key: string): string | undefined {
  return TUTORIAL_BY_CAT[key];
}
