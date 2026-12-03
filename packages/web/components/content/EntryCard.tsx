import Link from "next/link";
import type { LibEntry } from "@/lib/server/api";

type Props = {
  entry: LibEntry;
  /** 卡片下方的一句话说明，栏目页用它解释「为什么要看这条」 */
  note?: string;
  /** 默认直达独立页；案例库给 false 时也走独立页，保持内链一致 */
  showKind?: boolean;
};

const KIND: Record<LibEntry["kind"], string> = { ref: "版式", tpl: "模板", case: "案例" };

/** 汇总卡片上要展示的标签：案例只留中文分类；模板/版式再补关键词，最多 3 个 */
function tagsOf(entry: LibEntry): string[] {
  const out: string[] = [];
  const push = (v: string | undefined) => {
    const t = String(v ?? "").trim();
    if (!t || t === entry.cat || out.includes(t)) return;
    out.push(t);
  };
  push(entry.catTitle);
  if (entry.kind !== "case") {
    for (const k of entry.keywords ?? []) push(k);
  }
  return out.slice(0, 3);
}

/**
 * 内容栏目共用的条目卡片：整张卡就是一个内链，图片懒加载，服务端渲染。
 * 卡片只负责「把人送到独立页」，不在列表里展开提示词，避免列表页与详情页重复。
 */
export function EntryCard({ entry, note, showKind = true }: Props) {
  const tags = tagsOf(entry);
  return (
    <Link
      className="ecard"
      href={`/library/${encodeURIComponent(entry.code)}`}
      title={`${entry.title} · ${entry.code}`}
    >
      <div className="ecardshot">
        {entry.img ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={entry.img} alt={`${entry.code} ${entry.title}`} loading="lazy" />
        ) : (
          <span className="ecardph">文字模板</span>
        )}
      </div>
      <div className="ecardmeta">
        <span className="ecardcode">
          {entry.code}
          {showKind && <em>{KIND[entry.kind]}</em>}
        </span>
        <span className="ecardtitle">{entry.title}</span>
        {tags.length > 0 && (
          <span className="ecardtags">
            {tags.map((t) => (
              <span className="echip" key={t}>
                {t}
              </span>
            ))}
          </span>
        )}
        {note && <span className="ecardnote">{note}</span>}
      </div>
    </Link>
  );
}
