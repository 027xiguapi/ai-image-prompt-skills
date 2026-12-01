import type { Metadata } from "next";
import { UsersView } from "@/components/users/UsersView";

export const metadata: Metadata = { title: "用户管理 · 奶茶圈" };

export default function UsersPage() {
  return <UsersView />;
}
