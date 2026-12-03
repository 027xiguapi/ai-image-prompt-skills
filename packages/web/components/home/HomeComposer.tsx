"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowUp, FolderOpen, Plus, Sparkles, Wand2 } from "lucide-react";

/** 首页的需求输入：提交后把这句话带进创作台，不用在新页面重新打一遍 */
export function HomeComposer() {
  const router = useRouter();
  const [text, setText] = useState("");

  return (
    <form
      className="wscomposer"
      onSubmit={(e) => {
        e.preventDefault();
        const q = text.trim();
        router.push(`/create${q ? `?prompt=${encodeURIComponent(q)}` : ""}`);
      }}
    >
      <textarea
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="描述你想画的图：主体、风格、用途。例如「给咖啡品牌做一张白底主图，暖色调，留出标题位置」"
        aria-label="描述你的绘图需求"
      />
      <div className="wscomposer-bar">
        <Link className="wsact" href="/assets">
          <Plus size={14} /> 添加素材
        </Link>
        <Link className="wsact" href="/library">
          <FolderOpen size={14} /> 资产库
        </Link>
        <Link className="wsact" href="/prompts">
          <Wand2 size={14} /> 提示词
        </Link>
        <Link className="wsact" href="/create">
          <Sparkles size={14} /> 交给 Agent
        </Link>
        <button className="wssend" type="submit" aria-label="去创作台开始生成" title="去创作台">
          <ArrowUp size={16} strokeWidth={2.2} />
        </button>
      </div>
    </form>
  );
}
