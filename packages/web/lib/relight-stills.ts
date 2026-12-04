/**
 * 自动生成，请勿手改 —— 由 scripts/build-relight-stills.mjs 产出。
 * 每个光型对应一帧真实电影剧照，素材补齐后重跑脚本即可。
 */

export type RelightStill = {
  /** public 下的图片路径 */
  src: string;
  director: string;
  directorEn: string;
  film: string;
  year: number | null;
  /** 该剧照所属的导演风格分类（素材目录的一级分类） */
  categoryId: string;
  category: string;
  categoryShort: string;
  w: number;
  h: number;
};

export type RelightStillCategory = {
  id: string;
  title: string;
  /** 标签用的短名（"黑色悬疑与冷调惊悚" → "黑色悬疑"） */
  short: string;
  /** 这个分类下有几束光 */
  count: number;
};

export const RELIGHT_STILLS: Record<string, RelightStill> = {
  rembrandt: {
    src: "/relight/stills/rembrandt.webp",
    director: "维斯康蒂",
    directorEn: "LuchinoVisconti",
    film: "路德维希",
    year: null,
    categoryId: "05",
    category: "巴洛克华丽与浓墨重彩",
    categoryShort: "巴洛克华丽",
    w: 640,
    h: 276,
  },
  butterfly: {
    src: "/relight/stills/butterfly.webp",
    director: "岩井俊二",
    directorEn: "ShunjiIwai",
    film: "情书",
    year: 1995,
    categoryId: "09",
    category: "浪漫柔光与复古色调",
    categoryShort: "浪漫柔光",
    w: 640,
    h: 417,
  },
  loop: {
    src: "/relight/stills/loop.webp",
    director: "乔·赖特",
    directorEn: "Joe Wright",
    film: "傲慢与偏见",
    year: null,
    categoryId: "03",
    category: "大地暖调与自然光诗意",
    categoryShort: "大地暖调",
    w: 640,
    h: 272,
  },
  split: {
    src: "/relight/stills/split.webp",
    director: "丹尼斯·维伦纽瓦",
    directorEn: "Denis Villeneuve",
    film: "宿敌",
    year: 2013,
    categoryId: "01",
    category: "黑色悬疑与冷调惊悚",
    categoryShort: "黑色悬疑",
    w: 640,
    h: 268,
  },
  clamshell: {
    src: "/relight/stills/clamshell.webp",
    director: "李安",
    directorEn: "Ang Lee",
    film: "饮食男女",
    year: 1994,
    categoryId: "03",
    category: "大地暖调与自然光诗意",
    categoryShort: "大地暖调",
    w: 640,
    h: 360,
  },
  broad: {
    src: "/relight/stills/broad.webp",
    director: "罗杰·迪金斯",
    directorEn: "Roger Deakins",
    film: "席德与南希",
    year: null,
    categoryId: "03",
    category: "大地暖调与自然光诗意",
    categoryShort: "大地暖调",
    w: 640,
    h: 346,
  },
  short: {
    src: "/relight/stills/short.webp",
    director: "罗曼·波兰斯基",
    directorEn: "Roman Polanski",
    film: "罗斯玛丽的婴儿",
    year: null,
    categoryId: "01",
    category: "黑色悬疑与冷调惊悚",
    categoryShort: "黑色悬疑",
    w: 640,
    h: 344,
  },
  top: {
    src: "/relight/stills/top.webp",
    director: "蔡明亮",
    directorEn: "TsaiMing-liang",
    film: "不散",
    year: 2003,
    categoryId: "04",
    category: "极简冷构与静观长镜",
    categoryShort: "极简冷构",
    w: 640,
    h: 360,
  },
  rim: {
    src: "/relight/stills/rim.webp",
    director: "雷德利·斯科特",
    directorEn: "Ridley Scott",
    film: "决斗的人",
    year: null,
    categoryId: "02",
    category: "霓虹黑色与赛博未来",
    categoryShort: "霓虹黑色",
    w: 640,
    h: 360,
  },
  window: {
    src: "/relight/stills/window.webp",
    director: "小津安二郎",
    directorEn: "YasujiroOzu",
    film: "秋刀鱼之味",
    year: 1962,
    categoryId: "10",
    category: "东方美学与留白意境",
    categoryShort: "东方美学",
    w: 600,
    h: 455,
  },
  sunset: {
    src: "/relight/stills/sunset.webp",
    director: "泰伦斯·马力克",
    directorEn: "Terrence Malick",
    film: "歌声不绝",
    year: 2017,
    categoryId: "03",
    category: "大地暖调与自然光诗意",
    categoryShort: "大地暖调",
    w: 640,
    h: 273,
  },
  lowkey: {
    src: "/relight/stills/lowkey.webp",
    director: "大卫·芬奇",
    directorEn: "David Fincher",
    film: "异形3",
    year: null,
    categoryId: "01",
    category: "黑色悬疑与冷调惊悚",
    categoryShort: "黑色悬疑",
    w: 640,
    h: 270,
  },
  neon: {
    src: "/relight/stills/neon.webp",
    director: "尼古拉斯·雷弗恩",
    directorEn: "Nicolas Winding Refn",
    film: "霓虹恶魔",
    year: null,
    categoryId: "01",
    category: "黑色悬疑与冷调惊悚",
    categoryShort: "黑色悬疑",
    w: 640,
    h: 870,
  },
  candle: {
    src: "/relight/stills/candle.webp",
    director: "库布里克",
    directorEn: "StanleyKubrick",
    film: "巴里·林登",
    year: 1975,
    categoryId: "06",
    category: "超现实梦幻与心理畸变",
    categoryShort: "超现实梦幻",
    w: 640,
    h: 399,
  },
  volumetric: {
    src: "/relight/stills/volumetric.webp",
    director: "塔可夫斯基",
    directorEn: "AndreiTarkovsky",
    film: "乡愁",
    year: 1983,
    categoryId: "04",
    category: "极简冷构与静观长镜",
    categoryShort: "极简冷构",
    w: 640,
    h: 384,
  },
  hard: {
    src: "/relight/stills/hard.webp",
    director: "黑泽明",
    directorEn: "AkiraKurosawa",
    film: "用心棒",
    year: null,
    categoryId: "07",
    category: "动作史诗与高饱和色彩",
    categoryShort: "动作史诗",
    w: 640,
    h: 272,
  },
  soft: {
    src: "/relight/stills/soft.webp",
    director: "索菲亚·科波拉",
    directorEn: "SofiaCoppola",
    film: "处女之死",
    year: null,
    categoryId: "09",
    category: "浪漫柔光与复古色调",
    categoryShort: "浪漫柔光",
    w: 640,
    h: 353,
  },
};

/** 按分类聚合，只保留有光型的分类，按编号排序 —— 直接给筛选标签用 */
export const RELIGHT_STILL_CATEGORIES: RelightStillCategory[] = [
  {
    "id": "01",
    "title": "黑色悬疑与冷调惊悚",
    "short": "黑色悬疑",
    "count": 4
  },
  {
    "id": "02",
    "title": "霓虹黑色与赛博未来",
    "short": "霓虹黑色",
    "count": 1
  },
  {
    "id": "03",
    "title": "大地暖调与自然光诗意",
    "short": "大地暖调",
    "count": 4
  },
  {
    "id": "04",
    "title": "极简冷构与静观长镜",
    "short": "极简冷构",
    "count": 2
  },
  {
    "id": "05",
    "title": "巴洛克华丽与浓墨重彩",
    "short": "巴洛克华丽",
    "count": 1
  },
  {
    "id": "06",
    "title": "超现实梦幻与心理畸变",
    "short": "超现实梦幻",
    "count": 1
  },
  {
    "id": "07",
    "title": "动作史诗与高饱和色彩",
    "short": "动作史诗",
    "count": 1
  },
  {
    "id": "09",
    "title": "浪漫柔光与复古色调",
    "short": "浪漫柔光",
    "count": 2
  },
  {
    "id": "10",
    "title": "东方美学与留白意境",
    "short": "东方美学",
    "count": 1
  }
];
