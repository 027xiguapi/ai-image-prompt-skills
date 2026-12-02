"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";

export interface AuthUser {
  openid: string;
  nickname: string;
  avatar: string;
}

interface AuthState {
  ready: boolean;
  loggedIn: boolean;
  user: AuthUser | null;
  credits: number;
  configured: boolean;
  hint: string;
  refresh: () => Promise<void>;
  login: (invite?: string) => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

interface MeResponse {
  loggedIn: boolean;
  user: AuthUser | null;
  credits: number;
}

interface StatusResponse {
  configured: boolean;
  hint: string;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [loggedIn, setLoggedIn] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [credits, setCredits] = useState(0);
  const [configured, setConfigured] = useState(false);
  const [hint, setHint] = useState("");

  const refresh = useCallback(async () => {
    try {
      const [me, status] = await Promise.all([api<MeResponse>("/qq/me"), api<StatusResponse>("/qq/status")]);
      setLoggedIn(me.loggedIn);
      setUser(me.user);
      setCredits(me.credits ?? 0);
      setConfigured(status.configured);
      setHint(status.hint ?? "");
    } catch {
      // 登录态读取失败不阻断页面；保持未登录状态
      setLoggedIn(false);
      setUser(null);
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
    // 生成类接口成功后由 api() 派发，刷新余额
    const onChange = () => void refresh();
    window.addEventListener("mf:credits-changed", onChange);
    return () => window.removeEventListener("mf:credits-changed", onChange);
  }, [refresh]);

  const login = useCallback(async (invite?: string) => {
    const { url } = await api<{ ok: boolean; url: string }>("/qq/begin", {
      method: "POST",
      body: JSON.stringify(invite ? { invite } : {}),
    });
    window.location.assign(url); // QQ 授权须同页跳转；回调由服务端 302 回首页并写入 HttpOnly cookie
  }, []);

  const logout = useCallback(async () => {
    await api("/qq/logout", { method: "POST" });
    setLoggedIn(false);
    setUser(null);
    setCredits(0);
  }, []);

  const value = useMemo<AuthState>(
    () => ({ ready, loggedIn, user, credits, configured, hint, refresh, login, logout }),
    [ready, loggedIn, user, credits, configured, hint, refresh, login, logout],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAuth 必须在 AuthProvider 内使用");
  return ctx;
}
