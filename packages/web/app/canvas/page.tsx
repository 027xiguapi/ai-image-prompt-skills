import { DesignEditorLoader } from "@/components/design/DesignEditorLoader";

/**
 * /canvas = 设计编辑器（fabric.js）
 *   ?asset=<galleryId>  把已生成的图片放进画板直接改
 *   ?design=<galleryId> 打开已保存的设计稿
 *   ?demo=food          载入 public/psd/food.psd（默认）
 *   ?demo=psd           载入服务端即时生成的轻量示例
 *   ?demo=none          空画板
 * 旧的「分镜画布」已移除；历史 kind:"canvas" 文档仍可在时间轴页加载。
 */
export default async function CanvasPage({
  searchParams,
}: {
  searchParams: Promise<{ asset?: string; design?: string; demo?: string }>;
}) {
  const sp = await searchParams;
  // 显式指定 asset / design 时不塞示例，否则每次打开都是同一张餐饮菜单
  const fallback = sp.asset || sp.design ? null : "food";
  const demo = sp.demo === "none" ? null : (sp.demo ?? fallback);
  return <DesignEditorLoader initialAsset={sp.asset ?? null} initialDesign={sp.design ?? null} demo={demo} />;
}
