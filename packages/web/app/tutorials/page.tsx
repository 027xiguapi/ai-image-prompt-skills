import type { Metadata } from "next";
import Link from "next/link";
import { TUTORIALS, tutorialCategories } from "@/lib/content/tutorials";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  title: "AI 绘图教程 · 分步写完就能出图｜奶茶圈",
  description: `从封面、海报、电商主图到 3D 手办与漫画分镜，${TUTORIALS.length} 篇教程按「版式 → 文案 → 提示词 → 验收」拆解，每篇都附可直接复制的提示词与真实案例。`,
  keywords: ["AI 绘图教程", "AI 绘画入门", "提示词怎么写", "AI 海报教程", "AI 电商图教程", "AI 手办教程"],
  alternates: { canonical: "/tutorials" },
  openGraph: {
    type: "website",
    title: "AI 绘图教程 · 奶茶圈",
    description: "按场景拆开的 AI 绘图教程，每篇都给出可直接复制的提示词。",
    url: "/tutorials",
  },
};

export default function TutorialsPage() {
  const groups = tutorialCategories();

  const ld = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "AI 绘图教程",
    itemListElement: TUTORIALS.map((t, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: t.title,
      url: `${SITE}/tutorials/${t.slug}`,
    })),
  };

  return (
    <main className="hub">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />

      <nav className="hubcrumb" aria-label="面包屑">
        <Link href="/">首页</Link>
        <span>/</span>
        <span>教程</span>
      </nav>

      <header className="hubhero small">
        <p className="hubkicker">教程</p>
        <h1>AI 绘图教程：先学会看，再动手写</h1>
        <p className="hublead">
          每篇教程都按同一套顺序：先定版式，再写文案，然后才是风格词，最后给验收清单。
          文中的编号可以直接在图库里查到，提示词可以整段复制。
        </p>
      </header>

      {groups.map((g) => (
        <section className="hubsec" key={g.name}>
          <div className="hubsec-head">
            <h2>{g.name}</h2>
            <span className="hubsec-count">{g.items.length} 篇</span>
          </div>
          <div className="tutgrid">
            {g.items.map((t) => (
              <Link key={t.slug} className="tutcard" href={`/tutorials/${t.slug}`}>
                <span className="tutcardcat">
                  {t.category} · {t.readMinutes} 分钟
                </span>
                <h3>{t.title}</h3>
                <p>{t.lead}</p>
                <span className="tutcardtags">{t.tags.slice(0, 3).join(" · ")}</span>
                <span className="tutcardmore">读这篇 →</span>
              </Link>
            ))}
          </div>
        </section>
      ))}

      <section className="hubend">
        <div>
          <h2>想直接看成品？</h2>
          <p>案例库里每一张都附原始提示词与来源，先看别人怎么成，再回头改自己的。</p>
        </div>
        <div className="hubendacts">
          <Link className="actbtn primary" href="/cases">
            进案例库
          </Link>
          <Link className="actbtn" href="/prompts">
            进提示词库
          </Link>
        </div>
      </section>
    </main>
  );
}
