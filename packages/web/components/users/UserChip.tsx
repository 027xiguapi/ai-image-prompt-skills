"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";

type Me = { id: string; username: string; displayName: string; role: "admin" | "user" };

/** 顶栏里的 PostgreSQL 账号入口，与 QQ 登录互不干扰 */
export function UserChip() {
  const pathname = usePathname();
  const [me, setMe] = useState<Me | null>(null);
  const [credits, setCredits] = useState<number | null>(null);

  const refresh = useCallback(() => {
    api<{ user: Me | null }>("/auth/me")
      .then((r) => {
        setMe(r.user);
        if (r.user) api<{ account: { balance: number } }>("/wallet/me").then((w) => setCredits(w.account.balance)).catch(() => setCredits(null));
        else setCredits(null);
      })
      .catch(() => { setMe(null); setCredits(null); });
  }, []);

  useEffect(() => {
    refresh();
    window.addEventListener("mf-auth-changed", refresh);
    window.addEventListener("mf:credits-changed", refresh);
    return () => {
      window.removeEventListener("mf-auth-changed", refresh);
      window.removeEventListener("mf:credits-changed", refresh);
    };
  }, [refresh]);

  async function logout() {
    await api("/auth/logout", { method: "POST" });
    setMe(null);
    window.dispatchEvent(new Event("mf-auth-changed"));
  }

  if (!me) {
    return (
      <Link className="navpill" href="/login" title="用户名密码登录">
        账号登录
      </Link>
    );
  }

  return (
    <div className="userchip pg" title={`${me.displayName || me.username} · ${me.role === "admin" ? "管理员" : "用户"}`}>
      {me.role === "admin" && (
        <Link href="/users" className={`navlink${pathname.startsWith("/users") ? " on" : ""}`}>
          用户管理
        </Link>
      )}
      {credits !== null && (
        <Link className="walletchip" href="/wallet" title="查看积分钱包">
          ◈ {credits}
        </Link>
      )}
      <b>{(me.displayName || me.username).slice(0, 1).toUpperCase()}</b>
      <span>{me.displayName || me.username}</span>
      <button className="actbtn" onClick={() => void logout()}>退出</button>
    </div>
  );
}
