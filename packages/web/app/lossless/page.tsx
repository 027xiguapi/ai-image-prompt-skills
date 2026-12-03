import type { Metadata } from "next";
import { LosslessView } from "@/components/lossless/LosslessView";

export const metadata: Metadata = {
  title: "无损改图 · 只把 AI 改过的地方贴回原图｜奶茶圈",
  description:
    "上传原图与 AI 处理后的图，按像素差异自动识别改动范围，只把改过的地方贴回原图，其余像素一个字节都不动，导出 PNG 无损保存。全程在浏览器本地完成，图片不上传。",
  keywords: ["无损改图", "AI 改图", "局部重绘", "保留原图画质", "像素级蒙版"],
  alternates: { canonical: "/lossless" },
};

export default function Page() {
  return <LosslessView />;
}
