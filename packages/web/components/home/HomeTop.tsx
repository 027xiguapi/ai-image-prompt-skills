"use client";

import Link from "next/link";
import { CircleHelp, Gift } from "lucide-react";
import { UserChip } from "@/components/users/UserChip";

/** 首页右上角的一排入口：会员 / 邀请 / 帮助 / 账号，横向导航让位给左侧竖栏 */
export function HomeTop() {
  return (
    <div className="wstop">
      <Link className="wsvip" href="/wallet" title="积分钱包">
        ◈ 会员 · 积分
      </Link>
      <Link className="wstopbtn" href="/invite" title="邀请好友" aria-label="邀请好友">
        <Gift size={16} strokeWidth={1.8} />
      </Link>
      <Link className="wstopbtn" href="/docs" title="帮助与文档" aria-label="帮助与文档">
        <CircleHelp size={16} strokeWidth={1.8} />
      </Link>
      <UserChip />
    </div>
  );
}
