"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Blend,
  BookOpen,
  FileText,
  FolderOpen,
  GraduationCap,
  Home,
  Images,
  LayoutGrid,
  Lightbulb,
  LogIn,
  PenTool,
  Sparkles,
  Wand2,
} from "lucide-react";

/** 左侧竖排导航：图标 + 悬停文字，窄屏自动收成顶部横条 */
const NAV = [
  { href: "/", label: "首页", icon: Home },
  { href: "/create", label: "创作台", icon: Sparkles },
  { href: "/library", label: "图库", icon: Images },
  { href: "/cases", label: "案例库", icon: LayoutGrid },
  { href: "/prompts", label: "提示词库", icon: BookOpen },
  { href: "/tutorials", label: "教程", icon: GraduationCap },
  { href: "/tools", label: "工具箱", icon: Wand2 },
  { href: "/relight", label: "图片换光", icon: Lightbulb },
  { href: "/lossless", label: "无损改图", icon: Blend },
  { href: "/canvas", label: "画布", icon: PenTool },
  { href: "/assets", label: "资产库", icon: FolderOpen },
  { href: "/docs", label: "文档", icon: FileText },
];

export function HomeRail() {
  const pathname = usePathname();
  const isOn = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  return (
    <aside className="wsrail" aria-label="主导航">
      <Link className="wsrail-brand" href="/" title="奶茶圈">
        <img className="wsrail-logo" src="/brand/logo.png" alt="奶茶圈" width={34} height={34} />
      </Link>
      <nav className="wsrail-nav">
        {NAV.map((n) => {
          const Icon = n.icon;
          return (
            <Link
              key={n.href}
              href={n.href}
              className={`wsrail-item${isOn(n.href) ? " on" : ""}`}
              title={n.label}
              aria-label={n.label}
            >
              <Icon size={19} strokeWidth={1.7} />
              <span className="wsrail-tip">{n.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="wsrail-foot">
        <Link className="wsrail-item" href="/login" title="登录 / 账号" aria-label="登录">
          <LogIn size={18} strokeWidth={1.7} />
          <span className="wsrail-tip">登录</span>
        </Link>
      </div>
    </aside>
  );
}
