import type { Metadata } from "next";
import { AuthView } from "@/components/auth/AuthView";

export const metadata: Metadata = { title: "登录 · 奶茶圈" };

export default function LoginPage() {
  return <AuthView />;
}
