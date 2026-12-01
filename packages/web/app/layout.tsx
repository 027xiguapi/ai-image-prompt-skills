import type { Metadata } from "next";
import "./globals.css";
import { TopBar } from "@/components/TopBar";
import { AuthProvider } from "@/components/AuthProvider";

export const metadata: Metadata = {
  title: "MediaForge · 看见灵感，生成自己的图片",
  description: "从模板与案例里挑一套编号，填主体即可生成图片；图片 / 视频 / 音频共用一套内核与编号规约。",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <AuthProvider>
          <TopBar />
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}
