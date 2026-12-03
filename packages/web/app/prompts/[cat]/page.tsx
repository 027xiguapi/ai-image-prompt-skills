import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLibraryData } from "@/lib/server/api";
import { EntryCard } from "@/components/content/EntryCard";
import { REF_CATS, TPL_CATS, tutorialSlugFor } from "@/lib/content/categories";
import { SITE } from "@/lib/site";
import { TUTORIALS } from "@/lib/content/tutorials";

export const revalidate = 86400;

type Props = { params: Promise<{ cat: string }> };

type Resolved = {
  kind: "ref" | "tpl";
  key: string;
  label: string;
  desc: string;
  tutorial?: string;
};

/** slug 约定：ref-* 是版式参考，其余是模板分类；两者 key 有重名（comic）必须分开 */
function resolve(slug: string): Resolved | undefined {
  if (slug.startsWith("ref-")) {
    const key = slug.slice(4);
    const meta = REF_CATS.find((c) => c.key === key);
    if (!meta) return undefined;
    return { kind: "ref", key, label: `版式 · ${meta.label}`, desc: meta.desc, tutorial: tutorialSlugFor(key) };
  }
  const meta = TPL_CATS.find((c) => c.key === slug);
  if (!meta) return undefined;
  return { kind: "tpl", key: slug, label: `${meta.label}模板`, desc: meta.desc, tutorial: tutorialSlugFor(slug) };
}

/** 版式分类到案例分类的映射：两边分法不同，直接硬拼 key 会 404 */
const REF_TO_CASE: Record<string, string> = {
  social: "photo",
  infographic: "knowledge",
  comic: "comic",
  ip: "illustration",
  ecommerce: "product",
};

export function generateStaticParams() {
  return [...REF_CATS.map((c) => ({ cat: `ref-${c.key}` })), ...TPL_CATS.map((c) => ({ cat: c.key }))];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { cat } = await params;
  const r = resolve(cat);
  if (!r) return { title: "分类不存在 · 奶茶圈", robots: { index: false, follow: false } };

  const { entries } = await getLibraryData();
  const items = entries.filter((e) => e.kind === r.kind && e.cat === r.key);
  const title = `${r.label} · ${items.length} 条 AI 提示词｜奶茶圈`;

  return {
    title,
    description: `${r.label}共 ${items.length} 条可复制提示词。${r.desc} 每条带固定编号，可直接发给 Agent，也能复制到任意绘图工具。`,
    keywords: [r.label, `${r.label}提示词`, `AI ${r.label}`, "AI 绘画提示词", "提示词模板"],
    alternates: { canonical: `/prompts/${cat}` },
    openGraph: { type: "website", title, description: r.desc, url: `/prompts/${cat}` },
  };
}

export default async function PromptCatPage({ params }: Props) {
  const { cat } = await params;
  const r = resolve(cat);
  if (!r) notFound();

  const { entries } = await getLibraryData();
  const items = entries.filter((e) => e.kind === r.kind && e.cat === r.key);
  const tut = r.tutorial ? TUTORIALS.find((t) => t.slug === r.tutorial) : undefined;
  const siblings = (r.kind === "ref" ? REF_CATS : TPL_CATS).filter((c) => c.key !== r.key);
  const caseTarget = r.kind === "tpl" ? r.key : REF_TO_CASE[r.key] || "illustration";

  const ld = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: r.label,
    description: r.desc,
    url: `${SITE}/prompts/${cat}`,
    numberOfItems: items.length,
    itemListElement: items.slice(0, 100).map((e, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: `${e.code} ${e.title}`,
      url: `${SITE}/library/${encodeURIComponent(e.code)}`,
    })),
  };

  return (
    <main className="hub">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />

      <nav className="hubcrumb" aria-label="面包屑">
        <Link href="/">首页</Link>
        <span>/</span>
        <Link href="/prompts">提示词库</Link>
        <span>/</span>
        <span>{r.label}</span>
      </nav>

      <header className="hubhero small">
        <p className="hubkicker">{r.kind === "ref" ? "版式参考" : "提示词模板"} · {items.length} 条</p>
        <h1>{r.label}</h1>
        <p className="hublead">{r.desc}</p>
        {tut && (
          <p className="hubsec-desc">
            写法还没头绪？先读 <Link href={`/tutorials/${tut.slug}`}>{tut.title}</Link>，再看下面的条目。
          </p>
        )}
      </header>

      <div className="ecgrid">
        {items.map((e) => (
          <EntryCard key={e.code} entry={e} />
        ))}
      </div>

      <section className="hubsec">
        <div className="hubsec-head">
          <h2>同类的其他分类</h2>
          <Link href="/prompts">回提示词库 →</Link>
        </div>
        <div className="hubcats">
          {siblings.map((c) => (
            <Link
              key={c.key}
              href={r.kind === "ref" ? `/prompts/ref-${c.key}` : `/prompts/${c.key}`}
              className="hubcat"
            >
              {c.label}
              <span>{entries.filter((e) => e.kind === r.kind && e.cat === c.key).length}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="hubend">
        <div>
          <h2>想看看实际成品？</h2>
          <p>同一分类下的案例库有真实生成结果，对照着看更容易判断这段提示词值不值得抄。</p>
        </div>
        <div className="hubendacts">
          <Link className="actbtn primary" href={`/cases/${caseTarget}`}>
            看同类案例
          </Link>
          <Link className="actbtn" href="/create">
            直接生成
          </Link>
        </div>
      </section>
    </main>
  );
}
