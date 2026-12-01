"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV = [
  { href: "/", label: "画廊" },
  { href: "/library", label: "图库" },
  { href: "/tools", label: "工具" },
  { href: "/canvas", label: "画布" },
  { href: "/timeline", label: "时间轴" },
  { href: "/snapshots", label: "快照" },
  { href: "/providers", label: "能力表" },
];

export function TopBar() {
  const pathname = usePathname();
  return (
    <div className="topbar">
      <div className="brand">
        <span className="mark">MF</span>MediaForge
      </div>
      <nav className="nav">
        {NAV.map((n) => {
          const on = n.href === "/" ? pathname === "/" : pathname.startsWith(n.href);
          return (
            <Link key={n.href} href={n.href} className={`navpill${on ? " on" : ""}`}>
              {n.label}
            </Link>
          );
        })}
      </nav>
      <span className="spacer" />
      <span className="stat">Next.js 全栈 · 单进程</span>
    </div>
  );
}
