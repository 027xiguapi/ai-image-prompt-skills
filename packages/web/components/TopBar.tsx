"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV = [
  { href: "/", label: "发现" },
  { href: "/library", label: "图库" },
  { href: "/create", label: "创作台" },
  { href: "/canvas", label: "画布" },
  { href: "/timeline", label: "时间轴" },
  { href: "/snapshots", label: "快照" },
  { href: "/assets", label: "台账" },
  { href: "/providers", label: "能力表" },
];

export function TopBar() {
  const pathname = usePathname();
  return (
    <div className="topbar">
      <Link className="brand" href="/">
        <span className="mark">MF</span>
        <span className="brandtext">
          <b>MediaForge</b>
          <small>图像创作工作台</small>
        </span>
      </Link>
      <nav className="nav">
        {NAV.map((n) => {
          const on = n.href === "/" ? pathname === "/" : pathname.startsWith(n.href);
          return (
            <Link key={n.href} href={n.href} className={`navlink${on ? " on" : ""}`}>
              {n.label}
            </Link>
          );
        })}
      </nav>
      <span className="spacer" />
      <Link className="topcta" href="/create">
        开始创作 ↗
      </Link>
    </div>
  );
}
