"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";

/** 登录页：目前只保留 QQ 登录，账号密码入口暂时下线 */
export function AuthView() {
  const { loggedIn, user, configured: qqReady, hint: qqHint, login: qqLogin } = useAuth();
  const search = useSearchParams();
  const invite = (search.get("invite") ?? "").trim().toUpperCase().slice(0, 16);
  const [inviter, setInviter] = useState<{ nickname: string; avatar: string } | null>(null);
  const [inviteBad, setInviteBad] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // 邀请链接带 ?invite=CODE：先校验邀请码，顺便把邀请人昵称展示出来
  useEffect(() => {
    if (!invite) return;
    api<{ valid: boolean; referrer: { nickname: string; avatar: string } | null }>(
      `/invite/verify?code=${encodeURIComponent(invite)}`,
    )
      .then((r) => {
        if (r.valid && r.referrer) setInviter(r.referrer);
        else setInviteBad(true);
      })
      .catch(() => setInviteBad(true));
  }, [invite]);

  async function submitQQ() {
    setError("");
    if (!qqReady) return;
    setBusy(true);
    try {
      await qqLogin(invite || undefined);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="page authpage">
      <div className="authcard">
        <div className="authside">
          <span className="mark">奶</span>
          <h2>用 QQ 登录奶茶圈</h2>
          <p>一个按钮完成登录，不需要注册邮箱与密码。</p>
          <ul className="authpoints">
            <li>跳转 QQ 授权，授权回来即建立会话</li>
            <li>自动带入 QQ 昵称与头像</li>
            <li>积分、生成记录都跟账号绑定</li>
          </ul>
        </div>
        <div className="authmain">
          <h1>QQ 登录</h1>
          <p className="muted">登录后可管理自己的图片、设计稿与积分。</p>

          {invite && (
            <div className={`invitebanner${inviteBad ? " bad" : ""}`}>
              {inviter ? (
                <>
                  好友 <b>{inviter.nickname || "一位奶茶圈用户"}</b> 邀请你加入，登录后自动建立邀请关系。
                </>
              ) : inviteBad ? (
                "邀请码无效或已过期，你仍然可以正常登录。"
              ) : (
                "正在校验邀请码…"
              )}
            </div>
          )}

          <button
            type="button"
            className="qqauthbtn"
            onClick={() => void submitQQ()}
            disabled={busy || !qqReady}
          >
            <span className="qqbadge">QQ</span>
            {busy ? "正在跳转…" : "使用 QQ 登录"}
          </button>

          {!qqReady && <div className="authnote">{qqHint || "QQ 登录尚未配置：需要设置 QQ_APP_ID、QQ_APPKEY、QQ_REDIRECT_URI 后重启服务。"}</div>}
          {error && <div className="autherr">{error}</div>}
          {loggedIn && (
            <div className="authwho">
              已通过 QQ 登录：{user?.nickname || user?.openid}
              <Link href="/">进入工作台 →</Link>
            </div>
          )}

          <Link className="authback" href="/">
            ← 先随便看看，返回首页
          </Link>
        </div>
      </div>
    </main>
  );
}
