import type { Metadata } from "next";
import { DocsView } from "@/components/docs/DocsView";

export const metadata: Metadata = {
  title: "文档 · 本地安装 Skill / MCP | 奶茶圈",
  description: "把 SKILL 包放进宿主的技能目录，或把 MCP 服务接进客户端；两条路线都可以只用一条。",
};

export default function Page() {
  return <DocsView />;
}
