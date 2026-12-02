"use client";

import { useState } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";

/** 登录页：目前只保留 QQ 登录，账号密码入口暂时下线 */
export function AuthView() {
  const { loggedIn, user, configured: qqReady, hint: qqHint, login: qqLogin } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submitQQ() {
    setError("");
    if (!qqReady) return;
    setBusy(true);
    try {
      await qqLogin();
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
