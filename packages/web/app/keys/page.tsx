import type { Metadata } from "next";
import { KeysView } from "@/components/keys/KeysView";

export const metadata: Metadata = {
  title: "API 密钥 · OpenAI 兼容图像接口 | 奶茶圈",
  description: "创建 API 密钥，用 OpenAI 规则的 /v1/images/generations 与 /v1/images/edits 调用平台的文生图与图生图能力。",
};

export default function KeysPage() {
  return <KeysView />;
}
