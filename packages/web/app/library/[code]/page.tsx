import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { CopyButton } from "@/components/CopyButton";
import { getLibraryData, type LibEntry } from "@/lib/server/api";
import { tutorialSlugFor } from "@/lib/content/categories";
import { TUTORIALS } from "@/lib/content/tutorials";

export const revalidate = 86400;

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/+$/, "");

const KIND_LABEL: Record<LibEntry["kind"], string> = {
  ref: "版式",
  tpl: "模板",
  case: "案例",
};

const COMPOSE = 'node "$HOME/.workbuddy-ai/skills/milktea-image/bin/compose.mjs" build';

type Props = { params: Promise<{ code: string }> };

/** 站内相对图片地址补成绝对地址，结构化数据和 OG 都要求绝对 */
function absolute(url: string): string {
  return /^https?:\/\//i.test(url) ? url : `${SITE}${url.startsWith("/") ? "" : "/"}${url}`;
}

/** 把提示词压成一行，用于 description 与 meta */
function flatten(s: string, limit = 150): string {
  const t = String(s ?? "")
    .replace(/[#>*`|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > limit ? `${t.slice(0, limit)}…` : t;
}

async function findEntry(code: string): Promise<LibEntry | undefined> {
  const { entries } = await getLibraryData();
  const key = decodeURIComponent(code).toLowerCase();
  return entries.find((e) => e.code.toLowerCase() === key);
}

/**
 * CS 系列模板是案例的镜像（同图同正文），图库里已合并成案例条目。
 * 老链接 /library/CS-0001 用 301 落到对应案例页，保住已经在 sitemap / 搜索结果里的地址。
 */
async function aliasTarget(code: string): Promise<string | undefined> {
  const { aliases } = await getLibraryData();
  return aliases[decodeURIComponent(code).toLowerCase()];
}

/** 相关推荐：同分类 + 关键词重叠 + 同画幅 */
function related(all: LibEntry[], self: LibEntry, n = 8): LibEntry[] {
  const kw = new Set(self.keywords.map((k) => k.toLowerCase()));
  const scored = all
    .filter((x) => x.code !== self.code)
    .map((x) => {
      let score = 0;
      if (x.catKey === self.catKey) score += 3;
      for (const k of x.keywords) if (kw.has(String(k).toLowerCase())) score += 2;
      if (x.aspect && x.aspect === self.aspect) score += 1;
      return { x, score };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, n)
    .map((s) => s.x);
  if (scored.length >= n) return scored;
  const extra = all.filter((x) => x.code !== self.code && x.catKey === self.catKey && !scored.includes(x));
  return scored.concat(extra.slice(0, n - scored.length));
}

/**
 * 3719 条不在这里一次性预渲染：构建时间与内存不划算。
 * 页面本身仍是静态化输出（ISR 一天），首次访问生成后即缓存，sitemap 里已列全量 URL。
 */
export async function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  const e = await findEntry(code);
  if (!e) return { title: "条目不存在 · 奶茶圈", robots: { index: false, follow: false } };
  const kw = e.keywords.slice(0, 3).join("、");
  const kindLabel = `${KIND_LABEL[e.kind]}提示词`;
  const title = `${e.title} · ${e.code}｜${e.catTitle} · ${kindLabel} · ${e.aspect || "1:1"}`;
  const description = `${e.code} ${e.title}：${flatten(e.prompt || e.title)} 直接复制提示词即可生成，支持 Claude Code / Codex / WorkBuddy / MCP。`;
  return {
    title,
    description,
    keywords: [e.code, e.title, e.catTitle, ...e.keywords, kw, `${KIND_LABEL[e.kind]}提示词`, e.aspect, "AI 绘图提示词", "提示词模板", "奶茶圈"].filter(Boolean),
    alternates: { canonical: `/library/${e.code}` },
    openGraph: {
      type: "article",
      title,
      description,
      url: `/library/${e.code}`,
      images: e.img ? [{ url: absolute(e.img), alt: `${e.code} ${e.title}` }] : undefined,
    },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function EntryPage({ params }: Props) {
  const { code } = await params;
  const { entries } = await getLibraryData();
  const e = await findEntry(code);

  if (!e) {
    const target = await aliasTarget(code);
    if (target) permanentRedirect(`/library/${encodeURIComponent(target)}`);
    notFound();
  }

  const kindLabel = `${KIND_LABEL[e.kind]}提示词`;
  const remix = `${e.kind}:${encodeURIComponent(e.code)}`;
  const say =
    e.kind === "ref"
      ? `${e.code} 这个版式，主题换成：<写你的主题>，做一张 ${e.aspect || "1:1"} 的图`
      : `${e.code} 这个模板，主题换成：<写你的主题>，做一张 ${e.aspect || "1:1"} 的图`;
  const cmd = `${COMPOSE} "${e.actionId} ${e.specId} | ${flatten(e.prompt || e.title, 400)}"`;
  const picks = related(entries, e);

  // 面包屑指向内容层：/library 只是筛选器且已 noindex，别让爬虫绕回那里
  const hub = e.kind === "case" ? { href: "/cases", label: "案例库" } : { href: "/prompts", label: "提示词库" };
  const catHref =
    e.kind === "case" ? `/cases/${e.cat}` : e.kind === "ref" ? `/prompts/ref-${e.cat}` : `/prompts/${e.cat}`;
  const tutSlug = tutorialSlugFor(e.cat);
  const tut = tutSlug ? TUTORIALS.find((t) => t.slug === tutSlug) : undefined;

  const ld = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "ImageObject",
        name: `${e.code} ${e.title}`,
        description: flatten(e.prompt, 200),
        contentUrl: e.img ? absolute(e.img) : undefined,
        encodingFormat: "image/webp",
        representativeOfPage: true,
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "首页", item: `${SITE}/` },
          { "@type": "ListItem", position: 2, name: hub.label, item: `${SITE}${hub.href}` },
          { "@type": "ListItem", position: 3, name: `${e.catTitle}`, item: `${SITE}${catHref}` },
          { "@type": "ListItem", position: 4, name: e.code, item: `${SITE}/library/${e.code}` },
        ],
      },
    ],
  };

  return (
    <main className="lp">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />

      <nav className="lpcrumb" aria-label="面包屑">
        <Link href="/">首页</Link>
        <span>/</span>
        <Link href={hub.href}>{hub.label}</Link>
        <span>/</span>
        <Link href={catHref}>{e.catTitle}</Link>
        <span>/</span>
        <span className="lpbccode">{e.code}</span>
      </nav>

      <div className="lpwrap">
        <div className="lpshot">
          {e.img ? <img src={e.img} alt={`${e.code} ${e.title} - ${e.catTitle}提示词示例`} /> : <span className="fph">无预览</span>}
        </div>
        <div className="lpinfo">
          <h1>
            <span className="lph1code">{e.code}</span> {e.title}
          </h1>
          <div className="tagrow">
            <span className="chip">{e.catTitle}</span>
            <span className="chip">{kindLabel}</span>
            {e.aspect && <span className="chip">{e.aspect}</span>}
            <span className="chip">
              动作 {e.actionId} · 规格 {e.specId}
            </span>
          </div>
          {e.keywords.length > 0 && <p className="lpkw">关键词：{e.keywords.slice(0, 6).join(" / ")}</p>}

          <div className="lpacts">
            <Link className="actbtn primary" href={`/create?remix=${remix}`}>
              拿去二次创作
            </Link>
            <CopyButton text={say} label="复制一句话" />
            <Link className="actbtn" href="/library">
              回图库
            </Link>
          </div>

          <p className="lplead">
            这是「{e.catTitle}」分类下的一条{kindLabel}。<strong>{e.code}</strong> 可以直接发给 Agent，
            也可以把下面的提示词复制到任意绘图工具里改。
          </p>
          {tut && (
            <p className="lplead">
              <Link href={`/tutorials/${tut.slug}`}>这类图怎么从零写：{tut.title} →</Link>
            </p>
          )}
        </div>
      </div>

      <section className="lpsec">
        <h2>提示词正文</h2>
        <pre className="lpprompt">{e.prompt || "这条只有结构与比例，没有现成正文；照它的排版套上你的主题即可。"}</pre>
        <div className="lpacts">
          <CopyButton text={e.prompt || say} label="复制提示词" />
          <span className="pdhint">正文来自公开 prompt 合集，改编条目署名在条目内</span>
        </div>
      </section>

      <section className="lpsec">
        <h2>怎么用</h2>
        <ol className="pdsteps">
          <li>把编号和主题拼成一句话发给 Agent（Claude Code / Codex / WorkBuddy 都行），它会读这个编号的正文。</li>
          <li>
            想自己核对请求体，跑下面这条命令，输出 <code>positive</code> / <code>negative</code> / <code>params</code>。
          </li>
          <li>接了 MCP 时 Agent 能直接出图；没接就只拿到请求体，属正常。</li>
        </ol>
        <pre className="pdcmd">{cmd}</pre>
        <div className="lpacts">
          <CopyButton text={cmd} label="复制命令" />
          <span className="pdhint">Windows 用 PowerShell，macOS / Linux 同一条也行</span>
        </div>
      </section>

      {picks.length > 0 && (
        <section className="lpsec">
          <h2>相关推荐</h2>
          <div className="lpgrid">
            {picks.map((x) => (
              <Link className="lpcard" href={`/library/${encodeURIComponent(x.code)}`} key={`${x.kind}-${x.code}`}>
                <div className="lpcardshot">
                  {x.img ? <img src={x.img} alt={`${x.code} ${x.title}`} loading="lazy" /> : <span className="fph">无预览</span>}
                </div>
                <span className="lpcardcode">{x.code}</span>
                <span className="lpcardtitle">{x.title}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
