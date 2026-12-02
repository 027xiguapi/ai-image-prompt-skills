"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Check, Copy, RefreshCw, Users } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";

interface Invitee {
  openid: string;
  nickname: string;
  avatar: string;
  at: string;
}

interface InviteSummary {
  ok: boolean;
  code: string;
  count: number;
  invitedBy: { code: string; openid: string; nickname: string; at: string } | null;
  invitees: Invitee[];
}

const fmt = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
};

export function InviteView() {
  const { ready, loggedIn, user } = useAuth();
  const [data, setData] = useState<InviteSummary | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState<"link" | "code" | "">("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await api<InviteSummary>("/invite/me"));
    } catch (e) {
      setError((e as Error).message);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (!loggedIn) {
      setLoading(false);
      return;
    }
    void load();
  }, [ready, loggedIn, load]);

  const link =
    data?.code && typeof window !== "undefined"
      ? `${window.location.origin}/login?invite=${encodeURIComponent(data.code)}`
      : "";

  async function copy(kind: "link" | "code", text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      window.setTimeout(() => setCopied(""), 1600);
    } catch {
      setCopied("");
    }
  }

  if (!ready || loading) {
    return (
      <main className="page">
        <div className="panel invitecard">正在加载邀请数据…</div>
      </main>
    );
  }

  if (!loggedIn) {
    return (
      <main className="page">
        <div className="panel invitecard inviteguest">
          <h1>邀请好友</h1>
          <p className="muted">登录后会拿到属于你的邀请码，好友通过你的链接首次登录即可计入邀请数。</p>
          <Link className="invitebtn" href="/login">
            先登录
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1>邀请好友</h1>
          <p className="desc">把链接发给好友，对方用 QQ 首次登录后，邀请数自动 +1；重复登录不会重复计数。</p>
        </div>
      </div>

      {error && <div className="autherr">{error}</div>}

      {data && (
        <>
          <div className="invitestats">
            <div className="invitestat">
              <span className="invitestat-num">{data.count}</span>
              <span className="invitestat-label">已邀请用户</span>
            </div>
            <div className="invitestat">
              <span className="invitestat-num">{data.code}</span>
              <span className="invitestat-label">我的邀请码</span>
            </div>
            {data.invitedBy && (
              <div className="invitestat">
                <span className="invitestat-num small">{data.invitedBy.nickname || data.invitedBy.code}</span>
                <span className="invitestat-label">邀请你的人</span>
              </div>
            )}
          </div>

          <div className="panel invitecard">
            <div className="inviterow">
              <div className="invitelink" title={link}>
                {link}
              </div>
              <button type="button" className="invitebtn" onClick={() => void copy("link", link)}>
                {copied === "link" ? <Check size={15} /> : <Copy size={15} />}
                {copied === "link" ? "已复制" : "复制链接"}
              </button>
            </div>
            <div className="inviterow">
              <div className="invitecode">{data.code}</div>
              <button type="button" className="invitebtn ghost" onClick={() => void copy("code", data.code)}>
                {copied === "code" ? <Check size={15} /> : <Copy size={15} />}
                {copied === "code" ? "已复制" : "复制邀请码"}
              </button>
            </div>
            <p className="invitenote">
              好友打开链接 → 用 QQ 登录 → 系统自动把他的账号和你的邀请码绑定；邀请数实时汇总，无需手动确认。
            </p>
          </div>

          <div className="secthead">
            <h2 className="invitesect">
              <Users size={16} /> 已邀请的成员
            </h2>
            <button type="button" className="invitebtn ghost" onClick={() => void load()} disabled={loading}>
              <RefreshCw size={14} /> 刷新
            </button>
          </div>

          {data.invitees.length ? (
            <div className="invitelist">
              {data.invitees.map((it) => (
                <div key={it.openid} className="inviteuser">
                  {it.avatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={it.avatar} alt="" />
                  ) : (
                    <b>{(it.nickname || "?").slice(0, 1).toUpperCase()}</b>
                  )}
                  <div className="inviteuser-main">
                    <strong>{it.nickname || `用户 ${it.openid.slice(0, 6)}`}</strong>
                    <small>加入于 {fmt(it.at)}</small>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty">还没有人通过你的邀请加入。把链接发到群里试试？</div>
          )}

          {user && (
            <p className="invitenote muted">
              当前登录账号：{user.nickname || user.openid}。邀请关系只在新账号首次登录时写入，老用户重新登录不计入邀请数。
            </p>
          )}
        </>
      )}
    </main>
  );
}
