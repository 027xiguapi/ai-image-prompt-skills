import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLibraryData } from "@/lib/server/api";
import { EntryCard } from "@/components/content/EntryCard";
import { CASE_CATS } from "@/lib/content/categories";
import { SITE } from "@/lib/site";

export const revalidate = 86400;

type Props = { params: Promise<{ cat: string }> };

export function generateStaticParams() {
  return CASE_CATS.map((c) => ({ cat: c.key }));
}

function metaOf(key: string) {
  return CASE_CATS.find((c) => c.key === key);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { cat } = await params;
  const meta = metaOf(cat);
  if (!meta) return { title: "分类不存在 · 奶茶圈", robots: { index: false, follow: false } };

  const { entries } = await getLibraryData();
  const n = entries.filter((e) => e.kind === "case" && e.cat === cat).length;

  const title = `${meta.label}类 AI 图片案例 · ${n} 张成品与提示词｜奶茶圈`;
  return {
    title,
    description: `${meta.label}类共 ${n} 张 AI 生成案例。${meta.desc} 每张附原始提示词、作者与来源，可复制、可二次创作。`,
    keywords: [`${meta.label} AI 图片`, `${meta.label} 提示词`, `${meta.label} 案例`, "AI 绘图", "AI 图片生成"],
    alternates: { canonical: `/cases/${cat}` },
    openGraph: { type: "website", title, description: meta.desc, url: `/cases/${cat}` },
  };
}

export default async function CaseCatPage({ params }: Props) {
  const { cat } = await params;
  const meta = metaOf(cat);
  if (!meta) notFound();

  const { entries, catTitles } = await getLibraryData();
  const items = entries.filter((e) => e.kind === "case" && e.cat === cat);
  const label = catTitles[cat] || meta.label;

  const ld = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: `${label}类 AI 图片案例`,
    description: meta.desc,
    url: `${SITE}/cases/${cat}`,
    numberOfItems: items.length,
    mainEntity: {
      "@type": "ItemList",
      itemListElement: items.slice(0, 50).map((e, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: `${e.code} ${e.title}`,
        url: `${SITE}/library/${encodeURIComponent(e.code)}`,
      })),
    },
  };

  return (
    <main className="hub">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />

      <nav className="hubcrumb" aria-label="面包屑">
        <Link href="/">首页</Link>
        <span>/</span>
        <Link href="/cases">案例库</Link>
        <span>/</span>
        <span>{label}</span>
      </nav>

      <header className="hubhero small">
        <p className="hubkicker">{label} · {items.length} 张</p>
        <h1>{label}类 AI 图片案例</h1>
        <p className="hublead">{meta.desc}</p>
        <p className="hubsec-desc">
          想自己写：先看下面的成品，找到想要的质感，再点开任意一张抄提示词；
          想直接生成：用「{label}」相关的模板编号，换主题一句即可。
        </p>
      </header>

      <div className="ecgrid">
        {items.map((e) => (
          <EntryCard key={e.code} entry={e} showKind={false} />
        ))}
      </div>

      <section className="hubsec">
        <div className="hubsec-head">
          <h2>换一个方向</h2>
          <Link href="/cases">回案例库 →</Link>
        </div>
        <div className="hubcats">
          {CASE_CATS.filter((c) => c.key !== cat).map((c) => (
            <Link key={c.key} href={`/cases/${c.key}`} className="hubcat">
              {c.label}
              <span>{entries.filter((e) => e.kind === "case" && e.cat === c.key).length}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="hubend">
        <div>
          <h2>{label}类提示词模板</h2>
          <p>案例看的是结果，模板看的是写法。两边对照着看，最快建立手感。</p>
        </div>
        <div className="hubendacts">
          <Link className="actbtn primary" href={`/prompts/${cat}`}>
            看{label}模板
          </Link>
          <Link className="actbtn" href="/tutorials">
            找对应教程
          </Link>
        </div>
      </section>
    </main>
  );
}
