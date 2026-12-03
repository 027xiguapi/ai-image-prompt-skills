import type { Metadata } from "next";
import Link from "next/link";
import { getLibraryData } from "@/lib/server/api";
import { EntryCard } from "@/components/content/EntryCard";
import { REF_CATS, TPL_CATS } from "@/lib/content/categories";
import { SITE } from "@/lib/site";

export const revalidate = 86400;

export const metadata: Metadata = {
  title: "AI 提示词库 · 版式与模板，按编号查｜奶茶圈",
  description:
    "361 条可复制的 AI 绘图提示词：170 条版式参考讲结构（主体放哪、文字占多少），191 条模板讲写法（构图、光线、配色、材质）。按编号查，换主题不换骨架。",
  keywords: [
    "AI 提示词",
    "提示词模板",
    "AI 绘画提示词",
    "版式参考",
    "海报提示词",
    "电商主图提示词",
    "小红书封面提示词",
    "prompt 模板",
  ],
  alternates: { canonical: "/prompts" },
  openGraph: {
    type: "website",
    title: "AI 提示词库 · 奶茶圈",
    description: "版式讲结构、模板讲写法，361 条按编号可查的 AI 绘图提示词。",
    url: "/prompts",
  },
};

export default async function PromptsPage() {
  const { entries, catTitles } = await getLibraryData();
  const refs = entries.filter((e) => e.kind === "ref");
  const tpls = entries.filter((e) => e.kind === "tpl");
  const cases = entries.filter((e) => e.kind === "case");

  const ld = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "AI 提示词库",
    description: "按版式与模板两类整理的 AI 绘图提示词，带固定编号。",
    url: `${SITE}/prompts`,
    numberOfItems: refs.length + tpls.length,
    hasPart: [...REF_CATS.map((c) => ({ name: `版式 · ${c.label}`, url: `${SITE}/prompts/ref-${c.key}` })), ...TPL_CATS.map((c) => ({ name: `模板 · ${c.label}`, url: `${SITE}/prompts/${c.key}` }))].map(
      (x) => ({ "@type": "CollectionPage", name: x.name, url: x.url }),
    ),
  };

  return (
    <main className="hub">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />

      <nav className="hubcrumb" aria-label="面包屑">
        <Link href="/">首页</Link>
        <span>/</span>
        <span>提示词库</span>
      </nav>

      <header className="hubhero small">
        <p className="hubkicker">提示词库</p>
        <h1>AI 提示词库：版式讲结构，模板讲写法</h1>
        <p className="hublead">
          <b>{refs.length}</b> 条版式参考：告诉你主体放哪、文字占多少、留白怎么留，适合从零搭；
          <b>{tpls.length}</b> 条模板：把构图、光线、配色、材质写死，只换主题一句。
          编号固定，换主题不换骨架。
        </p>
        <div className="hubstats">
          <span>
            <b>{refs.length}</b> 条版式
          </span>
          <span>
            <b>{tpls.length}</b> 条模板
          </span>
          <span>
            <b>{cases.length}</b> 张案例
          </span>
        </div>
      </header>

      <section className="hubsec">
        <div className="hubsec-head">
          <div>
            <h2>版式参考</h2>
            <p className="hubsec-desc">
              先定结构：谁在上、谁在下、文字占多少。版式号形如 SC-001 / PD-001，按场景分五类。
            </p>
          </div>
        </div>
        <div className="hubcatgrid">
          {REF_CATS.map((c) => (
            <Link className="hubcatcard" key={c.key} href={`/prompts/ref-${c.key}`}>
              <span className="hubcatcard-num">版式</span>
              <h3>{c.label}</h3>
              <p>{c.desc}</p>
              <em>{refs.filter((e) => e.cat === c.key).length} 条 →</em>
            </Link>
          ))}
        </div>
        <div className="ecgrid">
          {refs.slice(0, 12).map((e) => (
            <EntryCard key={e.code} entry={e} />
          ))}
        </div>
      </section>

      <section className="hubsec">
        <div className="hubsec-head">
          <div>
            <h2>提示词模板</h2>
            <p className="hubsec-desc">
              照写法抄：构图、光线、配色、材质都写死。模板号形如 PD-001 / MG-001 / KN-001，按九类内容分。
            </p>
          </div>
        </div>
        <div className="hubcatgrid">
          {TPL_CATS.map((c) => (
            <Link className="hubcatcard" key={c.key} href={`/prompts/${c.key}`}>
              <span className="hubcatcard-num">模板</span>
              <h3>{c.label}模板</h3>
              <p>{c.desc}</p>
              <em>{tpls.filter((e) => e.cat === c.key).length} 条 →</em>
            </Link>
          ))}
        </div>
        <div className="ecgrid">
          {tpls.slice(0, 12).map((e) => (
            <EntryCard key={e.code} entry={e} />
          ))}
        </div>
      </section>

      <section className="hubsec">
        <div className="hubsec-head">
          <div>
            <h2>编号怎么用</h2>
            <p className="hubsec-desc">两种用法：发给 Agent，或自己跑编排入口拿请求体。</p>
          </div>
        </div>
        <div className="hubtwocol">
          <div className="hubcatblock">
            <h3>发给 Agent</h3>
            <p>把编号和主题拼成一句话，Agent 会按编号里的正文与参数出图。</p>
            <code className="hubcode">SC-001 这个版式，主题换成：秋日读书会，做一张 3:4 的图</code>
          </div>
          <div className="hubcatblock">
            <h3>自己跑入口</h3>
            <p>输出 positive / negative / params，复制到任意绘图工具都能用。</p>
            <code className="hubcode">node compose.mjs build "A-001 SP-01 | 主题：秋日读书会"</code>
          </div>
        </div>
        <div className="lpacts">
          <Link className="actbtn primary" href="/library">
            进图库筛选浏览
          </Link>
          <Link className="actbtn" href="/docs">
            安装 Skill / MCP
          </Link>
        </div>
      </section>
    </main>
  );
}
