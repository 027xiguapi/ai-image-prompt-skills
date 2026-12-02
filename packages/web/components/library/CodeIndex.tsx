import { getLibraryData, type LibEntry } from "@/lib/server/api";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** 2000 多个 <a> 如果走 React 节点，dev 下的 flight 数据会膨胀到 1MB 以上；拼成一段 HTML 只占几十 KB */
function linksOf(list: LibEntry[]): string {
  return list
    .map((e) => `<a href="/library/${esc(encodeURIComponent(e.code))}">${esc(e.code)}</a>`)
    .join("");
}

/**
 * 图库列表是客户端组件（首屏只渲染 120 条），爬虫拿不到条目链接。
 * 这里在服务端把全部编号排成索引，保证每个条目都能从列表页一跳到达。
 */
export async function CodeIndex() {
  const { entries } = await getLibraryData();
  const groups = [
    { kind: "ref" as const, label: "版式" },
    { kind: "tpl" as const, label: "模板" },
    { kind: "case" as const, label: "案例" },
  ];

  return (
    <section className="lpidx" aria-label="全部编号索引">
      {groups.map((g) => {
        const list = entries.filter((e) => e.kind === g.kind);
        if (!list.length) return null;
        return (
          <details key={g.kind} className="lpidxgroup" open={g.kind === "ref"}>
            <summary>
              全部 {list.length} 条{g.label}编号
            </summary>
            <div className="lpidxlist" dangerouslySetInnerHTML={{ __html: linksOf(list) }} />
          </details>
        );
      })}
    </section>
  );
}
