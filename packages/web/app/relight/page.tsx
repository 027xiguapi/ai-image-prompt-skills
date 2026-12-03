import type { Metadata } from "next";
import { RelightView } from "@/components/relight/RelightView";

export const metadata: Metadata = {
  title: "图片换光 · 选一个光型重新打光｜奶茶圈",
  description:
    "上传或选择一张图片，挑伦勃朗光、蝴蝶光、分割光、逆光、窗光等光型，保留人物身份与构图只改光线。优先图生图模型；没有模型时用本机方向、反差与冷暖近似。",
  keywords: ["图片换光", "重新打光", "AI 打光", "伦勃朗光", "蝴蝶光", "逆光", "图生图"],
  alternates: { canonical: "/relight" },
};

export default function Page() {
  return <RelightView />;
}
