/**
 * 种子数据：把 handraw-style 的 36 个主题色写入图片域 colors/ 目录。
 *
 * 数据来源：skills/handdraw-style-prompter/references/colors.json（yang0/handraw-style）。
 * 远端预览图未随仓库分发，这里只落编号与提示词，不写 preview 路径。
 * 幂等：重复跑只覆盖同编号文件。
 *
 * 用法：node scripts/seed-handraw-colors.mjs
 */
import { mkdirSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const outDir = join(root, "packages", "domain-image", "catalog", "colors");

// [id, family, 中文名, 英文名, 中文 slogan, 英文 slogan]
const COLORS = [
  ["C-01", "blue", "克莱因蓝", "Klein Blue", "纯粹之蓝 通向无限", "A DEEPER TOMORROW"],
  ["C-02", "blue", "马若雷勒蓝", "Majorelle Blue", "热带的阳光 也偏爱这抹蓝", "A BRIGHTER PLACE"],
  ["C-03", "blue", "普鲁士蓝", "Prussian Blue", "理性的深邃 沉淀思想", "A CALMER MIND"],
  ["C-04", "blue", "钴蓝", "Cobalt Blue", "清晰而充满生命力 日常亦可动人", "A BRIGHTER DAY"],
  ["C-05", "blue", "群青", "Ultramarine", "跨越时光的蓝 诗意而永恒", "A MORE POETIC LIFE"],
  ["C-06", "blue", "孔雀蓝", "Peacock Blue", "优雅而神秘 生而独特", "A RARER BEAUTY"],
  ["C-07", "green", "蒂芙尼蓝", "Tiffany Blue", "把美好封存 让日常闪闪发光", "A SWEETER LIFE"],
  ["C-08", "green", "湖蓝", "Cerulean Blue", "盛夏的光影 让心也变得轻盈", "A LIGHTER SUMMER"],
  ["C-09", "green", "薄荷绿", "Mint Green", "清新的气息 让生活更干净", "A FRESHER YOU"],
  ["C-10", "green", "鼠尾草绿", "Sage Green", "柔和的力量 让生活回归本真", "A KINDER HOME"],
  ["C-11", "green", "祖母绿", "Emerald Green", "深邃而珍贵 映照出更好的自己", "A MORE RADIANT YOU"],
  ["C-12", "green", "橄榄绿", "Olive Green", "来自地中海的风 让生活更从容", "A RICHER LIFE"],
  ["C-13", "red", "维罗纳绿", "Veronese Green", "古典的优雅 穿越时光而来", "A MORE TIMELESS YOU"],
  ["C-14", "red", "森林绿", "Forest Green", "林间的宁静 让心灵回归自然", "A QUIETER WORLD"],
  ["C-15", "red", "朱砂红", "Cinnabar Red", "东方的温度 点亮生活的诗意", "A WARMER TOMORROW"],
  ["C-16", "red", "中国红", "Chinese Red", "喜悦的色彩 连接每一个团圆", "A BRIGHTER TOGETHER"],
  ["C-17", "red", "勃艮第红", "Burgundy", "醇厚的时光 沉淀生活的品味", "A RICHER LIFE"],
  ["C-18", "red", "庞贝红", "Pompeian Red", "历史的回响 赋予当下新的力量", "A STRONGER TOMORROW"],
  ["C-19", "purple", "玫瑰红", "Rose Red", "热烈的浪漫 永不凋零", "A BRIGHTER HEART"],
  ["C-20", "purple", "洋红", "Magenta", "自信的姿态 走向更大的世界", "A BOLDER YOU"],
  ["C-21", "purple", "珊瑚粉", "Coral Pink", "海风的温柔 治愈所有疲惫", "A WARMER LIFE"],
  ["C-22", "purple", "灰粉", "Dusty Rose", "温柔的力量 让日常更美好", "A SOFTER TOMORROW"],
  ["C-23", "purple", "薰衣草紫", "Lavender", "浪漫的宁静 让心灵自由呼吸", "A CALMER TOMORROW"],
  ["C-24", "purple", "帝王紫", "Imperial Purple", "高贵的气度 成就非凡的自己", "A GREATER SELF"],
  ["C-25", "warm", "爱马仕橙", "Hermès Orange", "优雅的热爱 成就更好的自己", "A RICHER LIFE"],
  ["C-26", "warm", "柿子橙", "Persimmon Orange", "温暖的时光 总是带来好心情", "A WARMER SEASON"],
  ["C-27", "warm", "那不勒斯黄", "Naples Yellow", "柔和的光线 让平凡的日子也变得美好", "A KINDER MORNING"],
  ["C-28", "warm", "芥末黄", "Mustard Yellow", "复古的格调 让生活更有质感", "A BRIGHTER YOU"],
  ["C-29", "warm", "赭石", "Ochre", "大地的沉静 孕育永恒的美", "A DEEPER SELF"],
  ["C-30", "warm", "象牙白", "Ivory", "纯粹而柔软 让心回归宁静", "A PURER BEAUTY"],
  ["C-31", "neutral", "佩恩灰", "Payne's Grey", "冷静而深邃 沉淀思绪", "A CALMER MIND"],
  ["C-32", "neutral", "炭黑", "Charcoal Black", "克制而有力 现代而坚定", "A STRONGER SELF"],
  ["C-33", "neutral", "暖灰", "Warm Grey", "温和而耐看 让生活松弛下来", "A KINDER HOME"],
  ["C-34", "neutral", "奶油白", "Cream White", "轻柔而纯净 留下呼吸感", "A PURER BEAUTY"],
  ["C-35", "neutral", "石板灰", "Slate Gray", "理性而利落 充满建筑感", "A CLEARER VISION"],
  ["C-36", "neutral", "米驼色", "Taupe", "自然而高级 温柔又克制", "A SOFTER LIFE"],
];

mkdirSync(outDir, { recursive: true });

for (const [id, family, zh, en, quoteZh, quoteEn] of COLORS) {
  const item = {
    id,
    name: en,
    zh,
    en,
    family,
    quoteZh,
    quoteEn,
    promptZh: `主题色：${zh}（${en}）。`,
    promptEn: `Theme color: ${en}.`,
    tags: [family],
    status: "active",
  };
  writeFileSync(join(outDir, `${id}.json`), `${JSON.stringify(item, null, 2)}\n`, "utf8");
}

const written = readdirSync(outDir).filter((f) => f.endsWith(".json")).length;
console.log(JSON.stringify({ ok: true, dir: outDir, colors: written }));
