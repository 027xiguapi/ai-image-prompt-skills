import type { Metadata } from "next";
import { LibraryView } from "@/components/library/LibraryView";
import { CodeIndex } from "@/components/library/CodeIndex";

/**
 * 图库是「交互筛选器」：首屏只渲染 120 条、依赖客户端请求。
 * 内容层已由 /prompts 与 /cases 承接（服务端全量输出），这里不再重复抢占索引，
 * 但保留 follow，让爬虫仍能顺着编号索引走到每个条目独立页。
 */
export const metadata: Metadata = {
  title: "图库筛选器 · 按场景与比例浏览｜奶茶圈",
  description: "按版式、模板、样张混排筛选，支持关键词与分类过滤；点任意条目进入独立页。",
  robots: { index: false, follow: true },
};

export default function Page() {
  return (
    <>
      <LibraryView />
      <CodeIndex />
    </>
  );
}
