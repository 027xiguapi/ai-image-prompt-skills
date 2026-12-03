import Link from "next/link";
import { CopyButton } from "@/components/CopyButton";
import type { TutorialBlock } from "@/lib/content/tutorials";

/** 轻量行内格式：只认 **加粗**，不引入 markdown 解析器 */
function Rich({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith("**") && p.endsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong> : <span key={i}>{p}</span>,
      )}
    </>
  );
}

/** 标题转目录锚点：按块序号生成，稳定且不与正文冲突 */
export function sectionId(index: number): string {
  return `s${index}`;
}

/** 教程正文：结构化块渲染，服务端输出，爬虫拿到的是完整文本 */
export function TutorialBody({ blocks }: { blocks: TutorialBlock[] }) {
  return (
    <div className="tutbody">
      {blocks.map((b, i) => {
        switch (b.type) {
          case "h2":
            return (
              <h2 key={i} id={sectionId(i)}>
                {b.text}
              </h2>
            );
          case "p":
            return (
              <p key={i}>
                <Rich text={b.text} />
              </p>
            );
          case "list": {
            const List = b.ordered ? "ol" : "ul";
            return (
              <List key={i}>
                {b.items.map((it, j) => (
                  <li key={j}>
                    <Rich text={it} />
                  </li>
                ))}
              </List>
            );
          }
          case "code":
            return (
              <figure className="tutcode" key={i}>
                {b.caption && <figcaption>{b.caption}</figcaption>}
                <pre>
                  <code>{b.text}</code>
                </pre>
              </figure>
            );
          case "prompt":
            return (
              <div className="tutprompt" key={i}>
                <div className="tutprompthead">
                  <span>{b.label}</span>
                  <CopyButton text={b.text} label="复制提示词" />
                </div>
                <p>{b.text}</p>
              </div>
            );
          case "note":
            return (
              <div className="tutnote" key={i}>
                <Rich text={b.text} />
              </div>
            );
          case "table":
            return (
              <div className="tutablewrap" key={i}>
                <table className="tutable">
                  <thead>
                    <tr>
                      {b.head.map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr key={j}>
                        {r.map((c, k) => (
                          <td key={k}>{c}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "links":
            return (
              <div className="tutlinks" key={i}>
                <b>{b.title}</b>
                <ul>
                  {b.items.map((it) => (
                    <li key={it.href}>
                      <Link href={it.href}>{it.label}</Link>
                      {it.desc && <span>{it.desc}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            );
          default:
            return null;
        }
      })}
    </div>
  );
}

/** 目录：与 sectionId 对齐，只收 h2 */
export function tocOf(blocks: TutorialBlock[]): { id: string; text: string }[] {
  return blocks
    .map((b, i) => ({ b, i }))
    .filter((x) => x.b.type === "h2")
    .map((x) => ({ id: sectionId(x.i), text: (x.b as { text: string }).text }));
}
