import type { Metadata } from "next";
import { InviteView } from "@/components/invite/InviteView";

export const metadata: Metadata = { title: "邀请好友 · 奶茶圈" };

export default function InvitePage() {
  return <InviteView />;
}
