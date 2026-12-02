import { DesignEditorLoader } from "@/components/design/DesignEditorLoader";

/**
 * /canvas = 设计编辑器（fabric.js）
 *   ?asset=<galleryId>  把已生成的图片放进画板直接改
 *   ?design=<galleryId> 打开已保存的设计稿
 * 旧的「分镜画布」已移除；历史 kind:"canvas" 文档仍可在时间轴页加载。
 */
export default async function CanvasPage({ searchParams }: { searchParams: Promise<{ asset?: string; design?: string }> }) {
  const sp = await searchParams;
  return <DesignEditorLoader initialAsset={sp.asset ?? null} initialDesign={sp.design ?? null} />;
}
