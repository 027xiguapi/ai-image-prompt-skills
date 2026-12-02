"use client";

import type { Editor } from "@ydesign/core";
import { addImageFromUrl, addText, centerObject, getSelected, setArtboard, setBackgroundColor, setTextStyle } from "./engine";
import { ensureFontLoaded } from "./fonts";
import { VFE_ASSETS, filterPreviewUrl } from "./assets";

export interface StarterTemplate {
  id: string;
  name: string;
  category: string;
  width: number;
  height: number;
  background: string;
  ink: string;
  accent: string;
  title: string;
  subtitle?: string;
  serif?: boolean;
  /** 内置字体（来自 vue-fabric-editor 素材） */
  fontFile?: string;
  fontFamily?: string;
  /** 内置背景图（来自 vue-fabric-editor 素材） */
  backgroundImage?: string;
}

/** 内置模板：结构与参考图的「模板」库一致，点击即生成对应画板与标题。 */
export const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    id: "tpl-spring-outfit",
    name: "小红书 · 春日穿搭",
    category: "小红书",
    width: 750,
    height: 1000,
    background: "#f4f7d8",
    ink: "#23301b",
    accent: "#6b7f3a",
    title: "春日穿搭日记",
    subtitle: "IN THE SPRING",
    serif: true,
    fontFile: "汉体.ttf",
    fontFamily: "汉体",
  },
  {
    id: "tpl-sale",
    name: "促销 · 满减海报",
    category: "促销",
    width: 1080,
    height: 1440,
    background: "#fff1d6",
    ink: "#b0392a",
    accent: "#d98324",
    title: "限时特惠",
    subtitle: "满 300 立减 50",
    fontFile: "华康金刚黑.ttf",
    fontFamily: "华康金刚黑",
  },
  {
    id: "tpl-new-arrival",
    name: "小红书封面 · 新品",
    category: "小红书",
    width: 1080,
    height: 1440,
    background: "#ffe9e6",
    ink: "#8a2a1e",
    accent: "#c4574a",
    title: "新品上市",
    subtitle: "NEW ARRIVAL",
  },
  {
    id: "tpl-minimal",
    name: "极简白底 · 标题",
    category: "极简",
    width: 1080,
    height: 1080,
    background: "#ffffff",
    ink: "#241f1c",
    accent: "#8b7f72",
    title: "在这里写标题",
  },
  {
    id: "tpl-coffee",
    name: "咖啡新品 · 竖版",
    category: "餐饮",
    width: 1080,
    height: 1440,
    background: "#f3ede4",
    ink: "#4a2e1f",
    accent: "#a67c52",
    title: "春日咖啡",
    subtitle: "SPRING COFFEE",
    serif: true,
  },
  {
    id: "tpl-ecommerce-new",
    name: "电商 · 新品首发",
    category: "电商",
    width: 1080,
    height: 1440,
    background: "#fff4f0",
    ink: "#b0392a",
    accent: "#d98324",
    title: "新品首发",
    subtitle: "NEW ARRIVAL",
    fontFile: "华康金刚黑.ttf",
    fontFamily: "华康金刚黑",
  },
  {
    id: "tpl-hiring",
    name: "招聘 · 加入我们",
    category: "招聘",
    width: 1080,
    height: 1440,
    background: "#eef4ff",
    ink: "#1f3b73",
    accent: "#5b84c4",
    title: "加入我们",
    subtitle: "JOIN US",
  },
  {
    id: "tpl-knowledge",
    name: "知识卡片 · 三步法",
    category: "知识",
    width: 1080,
    height: 1440,
    background: "#f3f7ef",
    ink: "#2e6b57",
    accent: "#7aa08e",
    title: "三步搞定",
    subtitle: "3 STEPS",
  },
  {
    id: "tpl-coffee-dark",
    name: "咖啡 · 今日特调",
    category: "餐饮",
    width: 1080,
    height: 1440,
    background: "#1f1a17",
    ink: "#f7e6e1",
    accent: "#d9b48f",
    title: "今日特调",
    subtitle: "TODAY'S SPECIAL",
    serif: true,
  },
  {
    id: "tpl-blackgold",
    name: "极简 · 黑金",
    category: "极简",
    width: 1080,
    height: 1080,
    background: "#17130f",
    ink: "#e8c98a",
    accent: "#b9985f",
    title: "黑金质感",
    subtitle: "MINIMAL",
    serif: true,
  },
  {
    id: "tpl-midautumn",
    name: "节日 · 中秋",
    category: "节日",
    width: 1080,
    height: 1440,
    background: "#f7efe2",
    ink: "#8a5b3d",
    accent: "#c79a63",
    title: "中秋团圆",
    subtitle: "MID-AUTUMN",
    serif: true,
    fontFile: "汉体.ttf",
    fontFamily: "汉体",
  },
  {
    id: "tpl-goodfinds",
    name: "小红书 · 好物分享",
    category: "小红书",
    width: 750,
    height: 1000,
    background: "#fff0f3",
    ink: "#8a2a1e",
    accent: "#d98a86",
    title: "好物分享",
    subtitle: "GOOD FINDS",
  },
  {
    id: "tpl-landscape",
    name: "旅行 · 胶片风景",
    category: "旅行",
    width: 1080,
    height: 720,
    background: "#2a2320",
    backgroundImage: filterPreviewUrl("Vintage.png"),
    ink: "#fffdf8",
    accent: "#f7e6e1",
    title: "山野之间",
    subtitle: "WANDERLUST",
    fontFile: "华康金刚黑.ttf",
    fontFamily: "华康金刚黑",
  },
  {
    id: "tpl-sunset",
    name: "旅行 · 追日落",
    category: "旅行",
    width: 1080,
    height: 720,
    background: "#3a2a1f",
    backgroundImage: filterPreviewUrl("Sepia.png"),
    ink: "#fffdf8",
    accent: "#f3e3c8",
    title: "追一场日落",
    subtitle: "CHASE THE SUNSET",
    serif: true,
  },
  {
    id: "tpl-anniversary",
    name: "品牌 · 周年庆",
    category: "品牌",
    width: 1080,
    height: 1440,
    background: "#f7e6e1",
    ink: "#8a2a1e",
    accent: "#b0392a",
    title: "周年庆",
    subtitle: "ANNIVERSARY",
    fontFile: "华康金刚黑.ttf",
    fontFamily: "华康金刚黑",
  },
  {
    id: "tpl-mothers-day",
    name: "母亲节 · 暖心",
    category: "节日",
    width: 1080,
    height: 1440,
    background: "#fdecef",
    ink: "#a13a2b",
    accent: "#d98a86",
    title: "母亲节快乐",
    subtitle: "Happy Mother's Day",
    serif: true,
  },
];

export async function applyStarterTemplate(editor: Editor, tpl: StarterTemplate) {
  if (tpl.fontFile) {
    try {
      await ensureFontLoaded({ family: tpl.fontFamily || tpl.title, label: tpl.fontFamily || tpl.title, url: `${VFE_ASSETS}/fonts/${tpl.fontFile}`, builtin: true });
    } catch {
      /* 字体加载失败回退系统字体 */
    }
  }
  setArtboard(editor, tpl.width, tpl.height);
  setBackgroundColor(editor, tpl.background);
  editor.objectsHandler.clear();

  if (tpl.backgroundImage) {
    const bgImg = await addImageFromUrl(editor, tpl.backgroundImage, "背景图", { fullBleed: true });
    editor.layerHandler.sendToBack(bgImg.id);
  }

  const title = addText(editor, tpl.title);
  setTextStyle(editor, {
    fontFamily: tpl.fontFamily ?? (tpl.serif ? 'Georgia, "Songti SC", serif' : 'Microsoft YaHei, PingFang SC, sans-serif'),
    fontSize: Math.round(tpl.width * 0.085),
    fontWeight: "bold",
    fill: tpl.ink,
    textAlign: "center",
  });
  const titleObj = getSelected(editor)[0] ?? title;
  titleObj.set({ name: "标题" });
  centerObject(editor, titleObj, 0.88);
  titleObj.set({ top: Math.round(tpl.height * 0.16) });
  titleObj.setCoords();

  if (tpl.subtitle) {
    const sub = addText(editor, tpl.subtitle);
    setTextStyle(editor, {
      fontFamily: "Georgia, serif",
      fontSize: Math.round(tpl.width * 0.032),
      fontWeight: "normal",
      fill: tpl.accent,
      textAlign: "center",
    });
    const subObj = getSelected(editor)[0] ?? sub;
    subObj.set({ name: "副标题" });
    centerObject(editor, subObj, 0.8);
    subObj.set({ top: Math.round(tpl.height * 0.16) + Math.round(tpl.width * 0.085) * 1.25 });
    subObj.setCoords();
  }

  editor.historyHandler.init();
  editor.customCanvas.canvas.requestRenderAll();
}
