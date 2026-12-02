"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { UserChip } from "@/components/users/UserChip";

const NAV = [
  { href: "/", label: "发现" },
  { href: "/library", label: "图库" },
  { href: "/create", label: "创作台" },
  { href: "/canvas", label: "画布" },
  { href: "/timeline", label: "时间轴" },
  { href: "/snapshots", label: "快照" },
  { href: "/assets", label: "台账" },
  { href: "/providers", label: "能力表" },
  { href: "/docs", label: "文档" },
];

export function TopBar() {
  const pathname = usePathname();
  const { loggedIn, user, credits, configured, hint, login, logout } = useAuth();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [navOpen, setNavOpen] = useState(false);

  // 移动端菜单：换页后自动收起，避免遮挡内容
  useEffect(() => {
    setNavOpen(false);
  }, [pathname]);

  const onLogin = async () => {
    if (!configured) {
      setNotice(hint);
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      await login();
    } catch (e) {
      setNotice((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <>
      <div className="topbar">
        <Link className="brand" href="/">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="mark" src="/brand/logo.png" alt="奶茶圈" />
          <span className="brandtext">
            <b>奶茶圈</b>
            <small>图像创作工作台</small>
          </span>
        </Link>
        <nav className={`nav${navOpen ? " open" : ""}`} id="mf-nav">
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
        ) : (
          <button className="qqlogin" onClick={() => void onLogin()} disabled={busy} title={configured ? "使用 QQ 账号登录" : hint}>
            {busy ? "跳转中…" : "QQ 登录"}
          </button>
        )}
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
      {notice && (
        <div className="authnotice" role="alert">
          {notice}
          <button onClick={() => setNotice("")} aria-label="关闭">
            ×
          </button>
        </div>
      )}
    </>
  );
}
