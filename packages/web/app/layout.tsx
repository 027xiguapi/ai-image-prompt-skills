import type { Metadata } from "next";
import "./globals.css";
import { TopBar } from "@/components/TopBar";

export const metadata: Metadata = {
  title: "MediaForge · 三媒体工作台",
  description: "图片 / 视频 / 音频共用一套内核与编号规约的 Studio 前端",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <TopBar />
        {children}
      </body>
    </html>
  );
}
