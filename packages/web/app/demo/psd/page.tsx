import { DesignEditorLoader } from "@/components/design/DesignEditorLoader";

export const metadata = {
  title: "PSD 分层编辑演示 · 奶茶圈",
  description: "载入示例 PSD，逐层编辑后导出可继续编辑的 PSD / SVG 交付包。",
};

/**
 * /demo/psd：工作台里的分层交付演示
 *
 * 打开即载入一张由服务端生成的示例 PSD（背景 / 卡片 / 主体 / 标题 / 副标题），
 * 用户可以直接改图层，然后从「导出 → 交付包 PSD + SVG」走完导入 → 编辑 → 导出。
 */
export default function PsdDemoPage() {
  return <DesignEditorLoader demo="psd" />;
}
