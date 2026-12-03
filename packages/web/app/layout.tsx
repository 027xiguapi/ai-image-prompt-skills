import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AuthProvider } from "@/components/AuthProvider";
import { HomeRail } from "@/components/home/HomeRail";
import { HomeTop } from "@/components/home/HomeTop";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"),
  title: {
    default: "AI 绘图提示词库 · 教程与案例库｜奶茶圈",
    template: "%s",
  },
  description:
    "奶茶圈是一个 AI 绘图资料库：教程讲方法、案例库给成品、提示词库给可复制的编号。覆盖封面、海报、电商主图、手办、漫画、表情包与照片改造。",
  keywords: [
    "AI 绘图",
    "AI 绘画提示词",
    "提示词模板",
    "AI 图片生成",
    "AI 海报",
    "AI 电商主图",
    "AI 案例库",
    "奶茶圈",
  ],
  applicationName: "奶茶圈",
  authors: [{ name: "奶茶圈" }],
  openGraph: {
    type: "website",
    siteName: "奶茶圈",
    locale: "zh_CN",
    title: "AI 绘图提示词库 · 教程与案例库",
    description: "教程 + 案例库 + 提示词库：把一句主题变成一张能用的图。",
  },
  twitter: { card: "summary_large_image" },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 },
  },
  formatDetection: { telephone: false, email: false, address: false },
};

/** 移动端：禁掉双指缩放以外的自动缩放，贴刘海屏安全区 */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
  themeColor: "#f5f7f9",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <AuthProvider>
          <div className="wshell">
            <HomeRail />
            <div className="wspane">
              <HomeTop />
              {children}
            </div>
          </div>
        </AuthProvider>
      </body>
    </html>
  );
}
