import type { Metadata } from "next";
import Link from "next/link";
import { getLibraryData } from "@/lib/server/api";
import { EntryCard } from "@/components/content/EntryCard";
import { CASE_CATS } from "@/lib/content/categories";
import { SITE } from "@/lib/site";

export const revalidate = 86400;

export const metadata: Metadata = {
  title: "AI 图片案例库 · 真实成品与原始提示词｜奶茶圈",
  description:
    "1679 张 AI 生成图片案例，按照片改造、手绘、海报、知识图解、3D 手办、表情包、插画、电商产品、漫画九类整理。每张都附原始 prompt、作者与来源，可看成品、可抄参数、可二次创作。",
  keywords: [
    "AI 图片案例",
    "AI 绘画作品",
    "AI 生成图片",
    "提示词案例",
    "AI 海报案例",
    "AI 电商图",
    "AI 手办图",
    "AI 表情包",
  ],
  alternates: { canonical: "/cases" },
  openGraph: {
    type: "website",
    title: "AI 图片案例库 · 奶茶圈",
    description: "按场景整理的 AI 生成图片案例，附原始提示词与来源。",
    url: "/cases",
  },
};

export default async function CasesPage() {
  const { entries, catTitles } = await getLibraryData();
  const cases = entries.filter((e) => e.kind === "case");
  const groups = CASE_CATS.map((c) => ({ ...c, items: cases.filter((e) => e.cat === c.key) }));

  const ld = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "AI 图片案例库",
    description: "按九个场景分类整理的 AI 生成图片案例，附原始提示词。",
    url: `${SITE}/cases`,
    numberOfItems: cases.length,
    hasPart: CASE_CATS.map((c) => ({
      "@type": "CollectionPage",
      name: c.label,
      url: `${SITE}/cases/${c.key}`,
    })),
  };

  return (
    <main className="hub">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />

      <nav className="hubcrumb" aria-label="面包屑">
        <Link href="/">首页</Link>
        <span>/</span>
        <span>案例库</span>
      </nav>

      <header className="hubhero small">
        <p className="hubkicker">案例库</p>
        <h1>AI 图片案例库：{cases.length} 张成品，每张都带提示词</h1>
        <p className="hublead">
          这不是「作品欣赏」。每张卡片都能打开独立页，看到原始 prompt、参数、作者与来源仓库。
          先按场景找到想要的成品，再决定是抄参数还是二次创作。
        </p>
        <div className="hubcats">
          {groups.map((g) => (
            <Link key={g.key} href={`/cases/${g.key}`} className="hubcat">
              {catTitles[g.key] || g.label}
              <span>{g.items.length}</span>
            </Link>
          ))}
        </div>
      </header>

      {groups.map((g) =>
        g.items.length ? (
          <section className="hubsec" key={g.key} id={g.key}>
            <div className="hubsec-head">
              <div>
                <h2>{catTitles[g.key] || g.label} · AI 图片案例</h2>
                <p className="hubsec-desc">{g.desc}</p>
              </div>
              <Link href={`/cases/${g.key}`}>全部 {g.items.length} 张 →</Link>
            </div>
            <div className="ecgrid">
              {g.items.slice(0, 8).map((e) => (
                <EntryCard key={e.code} entry={e} showKind={false} />
              ))}
            </div>
          </section>
        ) : null,
      )}

      <section className="hubend">
        <div>
          <h2>看完案例，自己试一张</h2>
          <p>任意一张卡片都能「二次创作」：带着它的参数进创作台，换掉主体，其余照旧。</p>
        </div>
        <div className="hubendacts">
          <Link className="actbtn primary" href="/create">
            打开创作台
          </Link>
          <Link className="actbtn" href="/prompts">
            换成提示词库
          </Link>
        </div>
      </section>
    </main>
  );
}
