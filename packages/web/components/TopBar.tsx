"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Menu, X, ChevronDown } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { UserChip } from "@/components/users/UserChip";

/** 主导航只留内容层与三个高频入口，产品工具页收进「工作台」下拉 */
const CONTENT_NAV = [
  { href: "/tutorials", label: "教程" },
  { href: "/cases", label: "案例库" },
  { href: "/prompts", label: "提示词库" },
  { href: "/library", label: "图库" },
  { href: "/create", label: "创作台" },
  { href: "/docs", label: "文档" },
];

const WORK_NAV = [
  { href: "/lossless", label: "无损改图" },
  { href: "/canvas", label: "画布" },
  { href: "/demo/psd", label: "PSD 分层演示" },
  { href: "/timeline", label: "时间轴" },
  { href: "/snapshots", label: "快照" },
  { href: "/assets", label: "台账" },
  { href: "/providers", label: "能力表" },
  { href: "/keys", label: "API 密钥" },
  { href: "/invite", label: "邀请" },
];

export function TopBar() {
  const pathname = usePathname();
  const { loggedIn, user, credits, logout } = useAuth();
  const [navOpen, setNavOpen] = useState(false);
  const [qqOpen, setQqOpen] = useState(false);
  const [workOpen, setWorkOpen] = useState(false);

  // 换页后收起所有浮层，避免遮挡内容
  useEffect(() => {
    setNavOpen(false);
    setQqOpen(false);
    setWorkOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setQqOpen(false);
        setWorkOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const isOn = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  // 首页改成左侧竖栏导航，顶部不再叠一条横向导航（其余页面保持原样）
  if (pathname === "/") return null;

  return (
    <>
      <div className="topbar">
        <Link className="brand" href="/">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="mark" src="/brand/logo.png" alt="奶茶圈" />
          <span className="brandtext">
            <b>奶茶圈</b>
            <small>AI 绘图资料库</small>
          </span>
        </Link>
        <nav className={`nav${navOpen ? " open" : ""}`} id="mf-nav">
          {CONTENT_NAV.map((n) => (
            <Link key={n.href} href={n.href} className={`navlink${isOn(n.href) ? " on" : ""}`}>
              {n.label}
            </Link>
          ))}
          <div className="navdrop">
            <button
              type="button"
              className={`navlink navdropbtn${workOpen ? " on" : ""}`}
              aria-expanded={workOpen}
              onClick={() => setWorkOpen((v) => !v)}
            >
              工作台 <ChevronDown size={13} />
            </button>
            {workOpen && (
              <div className="navdropmenu">
                {WORK_NAV.map((n) => (
                  <Link key={n.href} href={n.href} className={`navdropitem${isOn(n.href) ? " on" : ""}`}>
                    {n.label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        </nav>
        <span className="spacer" />
        <UserChip />
        {loggedIn ? (
          <>
            <span className="creditpill" title="可用积分">
              ◈ {credits} 积分
            </span>
            <span className="userchip" title={user?.nickname || user?.openid}>
              {user?.avatar ? (
                <img src={user.avatar} alt="" />
              ) : (
                <b>{(user?.nickname || user?.openid || "?").slice(0, 1).toUpperCase()}</b>
              )}
              {user?.nickname || user?.openid}
            </span>
            <button className="logoutbtn" onClick={() => void logout()} title="退出登录">
              退出
            </button>
          </>
        ) : null}
        <button
          type="button"
          className="qqgroupbtn"
          title="扫码加入奶茶圈 QQ 群"
          onClick={() => setQqOpen(true)}
        >
          QQ 群
        </button>
        <Link className="topcta" href="/create">
          开始创作 ↗
        </Link>
        <button
          type="button"
          className={`navburger${navOpen ? " on" : ""}`}
          aria-expanded={navOpen}
          aria-controls="mf-nav"
          aria-label={navOpen ? "收起菜单" : "展开菜单"}
          onClick={() => setNavOpen((v) => !v)}
        >
          {navOpen ? <X size={18} /> : <Menu size={18} />}
        </button>
      </div>
      {qqOpen && (
        <div className="modalback" onClick={() => setQqOpen(false)}>
          <div className="modal qqgroup" onClick={(e) => e.stopPropagation()}>
            <div className="qqgroup-head">
              <h2>加入奶茶圈 QQ 群</h2>
              <button type="button" className="qqgroup-close" aria-label="关闭" onClick={() => setQqOpen(false)}>
                ×
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/qq-group.jpg" alt="奶茶圈 QQ 群二维码" />
            <p>扫码进群：使用交流、问题反馈、新功能抢先看。</p>
          </div>
        </div>
      )}
    </>
  );
}
