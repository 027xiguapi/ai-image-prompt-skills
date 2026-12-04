import type { Metadata } from "next";
import Link from "next/link";
import {
  Blend,
  Copy,
  FileImage,
  LayoutGrid,
  Lightbulb,
  Pencil,
  Scissors,
  ShoppingBag,
  Video,
  Wand2,
} from "lucide-react";
import { getLibraryData, getRankingData } from "@/lib/server/api";
import { TUTORIALS } from "@/lib/content/tutorials";
import { HomeComposer } from "@/components/home/HomeComposer";
import { HomeFeed } from "@/components/home/HomeFeed";
import { SITE } from "@/lib/site";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: { absolute: "AI 绘图提示词：教程 · 案例库 · 提示词库｜奶茶圈" },
  description:
    "不是产品介绍页：这里是一套可以照着做的 AI 绘图资料库。11 篇分步教程讲清封面、海报、主图、手办、漫画怎么写提示词；1679 张真实案例带原始 prompt；361 条版式与模板按编号可查。",
  keywords: [
    "AI 绘图提示词",
    "AI 绘画教程",
    "提示词模板",
    "AI 海报",
    "AI 电商主图",
    "小红书封面",
    "AI 手办",
    "AI 漫画",
    "图像生成案例",
  ],
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: "奶茶圈",
    title: "AI 绘图提示词：教程 · 案例库 · 提示词库",
    description: "教程 + 案例库 + 提示词库，三条路径都指向同一件事：把一句主题变成一张能用的图。",
    url: "/",
  },
};

/** 工具宫格：全部指向站内已有入口，不额外造没有落地的功能 */
const TOOLS = [
  { href: "/cases/product", label: "商品套图", desc: "白底、场景、卖点图", icon: ShoppingBag, tone: "blue" },
  { href: "/create", label: "爆款视频", desc: "分镜脚本到成片", icon: Video, tone: "red" },
  { href: "/canvas", label: "图片编辑", desc: "画布排版与改图", icon: Pencil, tone: "green" },
  { href: "/relight", label: "图片换光", desc: "伦勃朗光、逆光一键换", icon: Lightbulb, tone: "gray" },
  { href: "/tools?task=cutout", label: "智能抠图", desc: "去背景保留主体", icon: Scissors, tone: "violet" },
  { href: "/tools?task=upscale", label: "变清晰", desc: "放大补分辨率", icon: Wand2, tone: "amber" },
  { href: "/lossless", label: "无损改图", desc: "只贴回改过的地方", icon: Blend, tone: "sky" },
  { href: "/cases/product", label: "A+ / 详情页", desc: "电商详情图参考", icon: FileImage, tone: "teal" },
  { href: "/library", label: "爆款图复刻", desc: "照编号换主题", icon: Copy, tone: "pink" },
  { href: "/tools", label: "全部工具", desc: "压缩、OCR、转格式", icon: LayoutGrid, tone: "gray" },
];

export default async function HomePage() {
  const { entries } = await getLibraryData();
  const rankData = await getRankingData();

  const counts = {
    ref: entries.filter((e) => e.kind === "ref").length,
    tpl: entries.filter((e) => e.kind === "tpl").length,
    case: entries.filter((e) => e.kind === "case").length,
  };

  const ld = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "奶茶圈 · AI 绘图提示词资料库",
    description: "AI 绘图教程、真实案例与可复制的提示词模板。",
    url: `${SITE}/`,
    hasPart: [
      { "@type": "CollectionPage", name: "教程", url: `${SITE}/tutorials` },
      { "@type": "CollectionPage", name: "案例库", url: `${SITE}/cases` },
      { "@type": "CollectionPage", name: "提示词库", url: `${SITE}/prompts` },
    ],
  };

  return (
    <main className="hub home-hub">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />

      <div className="wsbody">
        <header className="wshero">
          <p className="wskicker">AI 绘图 · 从一句话到一张能用的图</p>
          <h1>
            让每张图
            <br />
            好看又好用
          </h1>
          <p className="wslead">
            {counts.case} 张真实案例带原始 prompt，{counts.ref + counts.tpl} 条版式与模板按编号可查，
            {TUTORIALS.length} 篇教程讲清楚怎么写。先在这里找方向，再去创作台出图。
          </p>
        </header>

        <HomeComposer />

        <section className="wstools" aria-label="工具入口">
          {TOOLS.map((t) => {
            const Icon = t.icon;
            return (
              <Link key={`${t.label}-${t.href}`} className="wstool" href={t.href}>
                <span className={`wstool-icon tone-${t.tone}`}>
                  <Icon size={18} strokeWidth={1.9} />
                </span>
                <span className="wstool-main">
                  <b>{t.label}</b>
                  <small>{t.desc}</small>
                </span>
              </Link>
            );
          })}
        </section>

        <section className="wsfeedsection" aria-label="作品流">
          <div className="wsfeedsection-head">
            <h2>作品与榜单</h2>
            <span>同一批图，四个看法：推荐 / 最新 / 最热 / 精选，换个分类再切一次。</span>
          </div>
          <HomeFeed data={rankData} />
        </section>

        <footer className="wsfoot">
          <div>
            <h3>想先看方法？</h3>
            <p>教程讲顺序，案例给成品，提示词库给骨架。三条路径都指向同一件事：把一句主题变成一张能用的图。</p>
          </div>
          <nav className="wsfoot-links">
            <Link href="/tutorials">教程 {TUTORIALS.length} 篇</Link>
            <Link href="/cases">案例库 {counts.case} 张</Link>
            <Link href="/prompts">提示词库 {counts.ref + counts.tpl} 条</Link>
            <Link href="/docs">安装 Skill / MCP</Link>
          </nav>
        </footer>
      </div>
    </main>
  );
}
