import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLibraryData } from "@/lib/server/api";
import { TUTORIALS, getTutorial } from "@/lib/content/tutorials";
import { TutorialBody, tocOf } from "@/components/content/TutorialBody";
import { SITE, absolute, flatten } from "@/lib/site";

export const revalidate = 86400;

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return TUTORIALS.map((t) => ({ slug: t.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const t = getTutorial(slug);
  if (!t) return { title: "教程不存在 · 奶茶圈", robots: { index: false, follow: false } };

  const { entries } = await getLibraryData();
  const cover = t.coverCode ? entries.find((e) => e.code === t.coverCode) : undefined;

  return {
    title: t.title,
    description: t.description,
    keywords: [...t.tags, "AI 绘图", "提示词", "奶茶圈"],
    alternates: { canonical: `/tutorials/${t.slug}` },
    openGraph: {
      type: "article",
      title: t.title,
      description: t.description,
      url: `/tutorials/${t.slug}`,
      publishedTime: t.updated,
      modifiedTime: t.updated,
      images: cover?.img ? [{ url: absolute(cover.img), alt: `${cover.code} ${cover.title}` }] : undefined,
    },
    twitter: { card: "summary_large_image", title: t.title, description: t.description },
  };
}

export default async function TutorialPage({ params }: Props) {
  const { slug } = await params;
  const t = await getTutorial(slug);
  if (!t) notFound();

  const { entries, catTitles } = await getLibraryData();
  const cover = t.coverCode ? entries.find((e) => e.code === t.coverCode) : undefined;
  const toc = tocOf(t.blocks);

  // 相关教程：同分类优先，不足再取其他分类最新的
  const sameCat = TUTORIALS.filter((x) => x.slug !== t.slug && x.category === t.category);
  const others = TUTORIALS.filter((x) => x.slug !== t.slug && x.category !== t.category && x.updated >= "2026-12-01");
  const related = sameCat.concat(others).slice(0, 3);

  const ld = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        headline: t.title,
        description: t.description,
        datePublished: t.updated,
        dateModified: t.updated,
        inLanguage: "zh-CN",
        author: { "@type": "Organization", name: "奶茶圈" },
        publisher: { "@type": "Organization", name: "奶茶圈" },
        mainEntityOfPage: `${SITE}/tutorials/${t.slug}`,
        image: cover?.img ? absolute(cover.img) : undefined,
        articleSection: t.category,
        keywords: t.tags.join(", "),
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "首页", item: `${SITE}/` },
          { "@type": "ListItem", position: 2, name: "教程", item: `${SITE}/tutorials` },
          { "@type": "ListItem", position: 3, name: t.title, item: `${SITE}/tutorials/${t.slug}` },
        ],
      },
      ...(t.faq?.length
        ? [
            {
              "@type": "FAQPage",
              mainEntity: t.faq.map((f) => ({
                "@type": "Question",
                name: f.q,
                acceptedAnswer: { "@type": "Answer", text: f.a },
              })),
            },
          ]
        : []),
    ],
  };

  return (
    <main className="tut">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />

      <nav className="hubcrumb" aria-label="面包屑">
        <Link href="/">首页</Link>
        <span>/</span>
        <Link href="/tutorials">教程</Link>
        <span>/</span>
        <span>{t.category}</span>
      </nav>

      <header className="tuthead">
        <p className="hubkicker">{t.category} · 约 {t.readMinutes} 分钟</p>
        <h1>{t.title}</h1>
        <p className="tutlead">{t.lead}</p>
        <div className="tutmeta">
          <span>更新于 {t.updated}</span>
          {t.tags.map((tag) => (
            <span className="tutchip" key={tag}>
              {tag}
            </span>
          ))}
        </div>
      </header>

      <div className="tutwrap">
        <article className="tutmain">
          {cover?.img && (
            <div className="tutcover">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={cover.img} alt={`${cover.code} ${cover.title} · ${t.title}示例`} />
              <span>
                示例：<Link href={`/library/${encodeURIComponent(cover.code)}`}>{cover.code} {cover.title}</Link>
              </span>
            </div>
          )}

          <TutorialBody blocks={t.blocks} />

          {t.faq?.length ? (
            <section className="tutfap">
              <h2>常见问题</h2>
              {t.faq.map((f) => (
                <details key={f.q} open>
                  <summary>{f.q}</summary>
                  <p>{f.a}</p>
                </details>
              ))}
            </section>
          ) : null}

          <section className="tutcta">
            <p>
              这篇里的编号都能在库里查到：<Link href="/prompts">提示词库</Link> ·
              <Link href="/cases">案例库</Link>
            </p>
            <div className="lpacts">
              <Link className="actbtn primary" href="/create">
                打开创作台
              </Link>
              <Link className="actbtn" href="/tutorials">
                回教程列表
              </Link>
            </div>
          </section>
        </article>

        <aside className="tutaside">
          {toc.length > 1 && (
            <div className="tutnav">
              <b>本文目录</b>
              <ul>
                {toc.map((s) => (
                  <li key={s.id}>
                    <a href={`#${s.id}`}>{s.text}</a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {related.length > 0 && (
            <div className="tutnav">
              <b>接着读</b>
              <ul>
                {related.map((r) => (
                  <li key={r.slug}>
                    <Link href={`/tutorials/${r.slug}`}>{r.title}</Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="tutnav">
            <b>相关场景</b>
            <ul>
              <li>
                <Link href="/prompts">全部提示词（{entries.filter((e) => e.kind !== "case").length} 条）</Link>
              </li>
              <li>
                <Link href="/cases">全部案例（{entries.filter((e) => e.kind === "case").length} 张）</Link>
              </li>
              {entries
                .filter((e) => e.kind === "case")
                .slice(0, 3)
                .map((e) => (
                  <li key={e.code}>
                    <Link href={`/library/${encodeURIComponent(e.code)}`}>
                      {catTitles[e.cat] || e.catTitle} · {flatten(e.title, 12)}
                    </Link>
                  </li>
                ))}
            </ul>
          </div>
        </aside>
      </div>
    </main>
  );
}
