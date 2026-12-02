import type { Metadata } from "next";
import { WalletView } from "@/components/wallet/WalletView";

export const metadata: Metadata = { title: "积分钱包 · MediaForge" };

export default function WalletPage() {
  return <WalletView />;
}
