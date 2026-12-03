"use client";

import dynamic from "next/dynamic";

/**
 * 设计编辑器只在浏览器里跑：fabric 在 SSR 阶段会摸 document。
 * 用 next/dynamic(ssr:false) 单独装载，避免 Next 服务端预渲染时报错。
 */
const DesignEditor = dynamic(() => import("./DesignEditor").then((m) => m.DesignEditor), {
  ssr: false,
  loading: () => (
    <div className="dse-loading">
      <span className="dse-spinner" />
      正在加载设计编辑器…
    </div>
  ),
});

export function DesignEditorLoader({
  initialAsset,
  initialDesign,
  demo,
}: {
  initialAsset?: string | null;
  initialDesign?: string | null;
  demo?: string | null;
}) {
  return <DesignEditor initialAsset={initialAsset} initialDesign={initialDesign} demo={demo} />;
}
