/** 灯箱底部的一行提示与跳转 */

export function ShowcaseFooter() {
  return (
    <div className="relative z-[6] flex flex-wrap items-center gap-2.5 px-[30px] pb-4 font-mono text-[10.5px] tracking-[.06em] text-[#b3aea6] max-[1080px]:px-4">
      <span>光片取自真实电影截图</span>
      <span className="size-[3px] rounded-full bg-[#d8d3cb]" />
      <span>移动鼠标浏览 · 点光片放大看提示词</span>
      <span className="size-[3px] rounded-full bg-[#d8d3cb]" />
      <span>场景 / 类型 / 情绪 可叠加筛选</span>
      <span className="size-[3px] rounded-full bg-[#d8d3cb]" />
      <a href="#lighting-skills" className="text-[#8f8a82] no-underline transition-colors hover:text-[#b0392a]">
        看同一张脸的 17 种打光 ↓
      </a>
    </div>
  );
}
