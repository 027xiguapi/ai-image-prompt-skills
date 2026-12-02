"use client";

/**
 * 文档页：本地安装 SKILL 包 / MCP 服务。
 * 内容与 docs/01-接入指南.md 对齐；页面只放「拿到包 → 装进去 → 自检」这条最短路径。
 */
import { useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { useToast } from "@/components/Toast";
import { Fold } from "@/components/Fold";

const NAV = [
  { id: "prepare", label: "准备安装包" },
  { id: "skill", label: "安装 Skill" },
  { id: "mcp", label: "接入 MCP" },
  { id: "verify", label: "验收清单" },
  { id: "faq", label: "常见报错" },
];

type Os = "win" | "posix";

const ROOT: Record<Os, string> = { win: "C:/milktea", posix: "/opt/milktea" };

export function DocsView() {
  const { toast, toastView } = useToast();
  const [os, setOs] = useState<Os>("win");
  const [client, setClient] = useState("json");

  const copy = async (text: string, name: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`已复制${name ? ` · ${name}` : ""}`);
    } catch {
      toast("复制失败：浏览器没给剪贴板权限，手动选中即可", true);
    }
  };

  const root = ROOT[os];
  const entry = `${root}/dist/milktea-mcp/bin/milktea-mcp.mjs`;
  const studio = `${root}/dist/milktea-mcp/studio`;

  const jsonCfg = `{
  "mcpServers": {
    "milktea": {
      "command": "node",
      "args": ["${entry}"],
      "env": { "MILKTEA_STUDIO_DIR": "${studio}" }
    }
  }
}`;

  const tomlCfg = `[mcp_servers.milktea]
command = "node"
args = ["${entry}"]
env = { MILKTEA_STUDIO_DIR = "${studio}" }`;

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <h1>文档 · 本地安装</h1>
          <p className="desc">
            SKILL 包负责「看懂编号、按规约编排」，MCP 服务负责「真正执行、出图出片」。
            只装一条也能用：只要编号不要结果，装 Skill；要在对话里直接拿到结果，装 MCP。两条都装才是完整形态。
          </p>
          <p className="desc">
            要用 HTTP 从外部程序出图？→ <Link href="/keys">创建 API 密钥</Link>，走 OpenAI 规则的{" "}
            <code>/v1/images/generations</code> 与 <code>/v1/images/edits</code>（详见 <code>docs/18-OpenAI兼容接口.md</code>）。
          </p>
        </div>
      </div>

      <div className="docwrap">
        <aside className="docnav">
          {NAV.map((n) => (
            <a key={n.id} href={`#${n.id}`}>
              {n.label}
            </a>
          ))}
          <div className="docnavfoot">
            <b>完整版</b>
            <span>仓库里的接入指南覆盖五种分发形态与全部宿主差异。</span>
            <a href="https://github.com/027xiguapi/ai-image-prompt-skills" target="_blank" rel="noreferrer">
              去 GitHub 看源码 ↗
            </a>
          </div>
        </aside>

        <div className="docmain">
          {/* ---------- 0. 准备 ---------- */}
          <section className="docsec" id="prepare">
            <h2>准备安装包</h2>
            <p className="doclead">
              先确认运行环境，再从仓库构建一份自包含产物。安装包不需要 <code>node_modules</code>，装到任意目录都能跑。
            </p>

            <ul className="docreq">
              <li>
                <b>Node ≥ 22.18</b>：源码与自包含包都用到原生 TypeScript 类型剥离，低版本会直接报语法错误。
              </li>
              <li>
                <b>可选依赖</b>：本地图像动作（压缩 / 放大 / OCR）另需 <code>sharp</code> 与 <code>tesseract.js</code>，其余工具与编排不依赖。
              </li>
            </ul>

            <CodeBlock
              name="构建命令"
              text={`git clone https://github.com/027xiguapi/ai-image-prompt-skills.git
cd ai-image-prompt-skills
pnpm install
pnpm build:all        # 三域 skill + MCP + 图库 + 工作流，末尾自动跑 3 个 verify`}
              onCopy={copy}
            />

            <p className="doclead">构建完会得到这些东西，后面按需取用：</p>
            <CodeBlock
              name="产物结构"
              text={`dist/
  skill-image/       # 图片域 SKILL 包（另有 skill-video / skill-audio，互相独立）
    SKILL.md         # 契约：动作表 + 按需查表索引 + 禁止行为
    bin/compose.mjs  # 只读编排入口，catalog 已内联
    references/      # 完整字典，按需读，别一次全塞进上下文
  milktea-mcp/
    bin/milktea-mcp.mjs   # 单文件 MCP 入口（stdio）
  milktea-workbuddy-v0.4.0.zip   # pnpm build:workbuddy 产出的一键安装包`}
              onCopy={copy}
            />
          </section>

          {/* ---------- 1. Skill ---------- */}
          <section className="docsec" id="skill">
            <h2>安装 Skill 包</h2>

            <Step n="1" title="选一个域，装一个就够">
              三个域的编号体系各自独立，一次装三套只会让模型在选号时分不清边界。做图片就装
              <code>skill-image</code>，视频 / 音频同理。
            </Step>

            <Step n="2" title="把整个目录放进宿主的 skills 目录">
              目录名建议用 <code>milktea-image</code>。整个目录一起拷，<code>bin/</code> 与
              <code>references/</code> 缺一不可；没有 <code>SKILL.md</code> 的目录不会被当成 skill。
            </Step>

            <table className="docpaths">
              <thead>
                <tr>
                  <th>宿主</th>
                  <th>技能目录</th>
                  <th>生效范围</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>WorkBuddy（当前版本，用户级）</td>
                  <td>
                    <code>~/.workbuddy-ai/skills/&lt;包名&gt;</code>
                  </td>
                  <td>所有工作区</td>
                </tr>
                <tr>
                  <td>WorkBuddy（旧版客户端）</td>
                  <td>
                    <code>~/.workbuddy/skills/&lt;包名&gt;</code>
                  </td>
                  <td>所有工作区</td>
                </tr>
                <tr>
                  <td>WorkBuddy（项目级）</td>
                  <td>
                    <code>&lt;工作区&gt;/.workbuddy-ai/skills/&lt;包名&gt;</code>
                  </td>
                  <td>仅该工作区</td>
                </tr>
                <tr>
                  <td>Codex</td>
                  <td>
                    <code>~/.codex/skills/&lt;包名&gt;</code>
                  </td>
                  <td>全局</td>
                </tr>
                <tr>
                  <td>DSH</td>
                  <td>
                    <code>~/.dsh/skills/&lt;包名&gt;</code>
                  </td>
                  <td>全局</td>
                </tr>
              </tbody>
            </table>

            <CodeBlock
              name="PowerShell 拷贝"
              text={`$dst = Join-Path $HOME ".workbuddy-ai/skills"
New-Item -ItemType Directory -Force $dst | Out-Null
Copy-Item -Recurse -Force ".\\dist\\skill-image" (Join-Path $dst "milktea-image")`}
              onCopy={copy}
            />
            <CodeBlock
              name="macOS / Linux 拷贝"
              text={`mkdir -p ~/.workbuddy-ai/skills
cp -R dist/skill-image ~/.workbuddy-ai/skills/milktea-image`}
              onCopy={copy}
            />

            <Step n="3" title="重启会话">
              宿主只在启动时扫描 skills 目录，拷完不重启是不会出现在列表里的。
              <span className="docinline">旧版客户端读 <code>~/.workbuddy/skills</code>，新版读 <code>~/.workbuddy-ai/skills</code>；两个目录同时存在时以会话实际扫描的那个为准。</span>
            </Step>

            <Step n="4" title="自检：入口能跑、能校验、能出 payload">
              包内入口是自包含的，不读磁盘、不联网、不写盘，可以直接在安装位置验。
            </Step>

            <CodeBlock
              name="Skill 自检"
              text={`# 版本号能看出包和仓库是不是同一份
node ~/.workbuddy-ai/skills/milktea-image/bin/compose.mjs --version

# 内联 catalog 的结构与引用
node ~/.workbuddy-ai/skills/milktea-image/bin/compose.mjs validate

# 正常链路：B-01 是图生图，必须给 --ref
node ~/.workbuddy-ai/skills/milktea-image/bin/compose.mjs build "B-01 | 手里握着奶茶" --ref https://example.com/me.jpg`}
              onCopy={copy}
              winText={`node $HOME\\.workbuddy-ai\\skills\\milktea-image\\bin\\compose.mjs --version
node $HOME\\.workbuddy-ai\\skills\\milktea-image\\bin\\compose.mjs validate
node $HOME\\.workbuddy-ai\\skills\\milktea-image\\bin\\compose.mjs build "B-01 | 手里握着奶茶" --ref https://example.com/me.jpg`}
              os={os}
            />

            <div className="docnote">
              <b>只读面只有五个命令</b>：<code>domains / validate / list / build / search</code>。
              <code>run / studio / gallery / plan / export</code> 会返回 <code>READ_ONLY_BUNDLE</code> 并以退出码 1 结束 ——
              发请求与写盘只属于 MCP，Skill 包里故意不给。
            </div>

            <p className="doclead">
              验证是否真的装好了：让 Agent 回答「B-01 是什么组合？包含哪些约束？」，能准确说出动作、风格、规格、参数、约束；
              再让它算 B-01 的 payload，看它是不是真的调了 <code>bin/compose.mjs</code>。自己手拼字段就说明它没按 SKILL.md 走。
            </p>
          </section>

          {/* ---------- 2. MCP ---------- */}
          <section className="docsec" id="mcp">
            <h2>接入 MCP 服务</h2>
            <p className="doclead">
              所有支持 MCP 的客户端都走同一套 stdio 约定，只有三个字段要填：
            </p>

            <table className="docpaths">
              <thead>
                <tr>
                  <th>字段</th>
                  <th>值</th>
                  <th>说明</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <code>command</code>
                  </td>
                  <td>
                    <code>node</code>
                  </td>
                  <td>找不到 node 的平台填绝对路径，如 <code>C:\Program Files\nodejs\node.exe</code></td>
                </tr>
                <tr>
                  <td>
                    <code>args</code>
                  </td>
                  <td>
                    <code>[&quot;&lt;绝对路径&gt;/milktea-mcp.mjs&quot;]</code>
                  </td>
                  <td>必须绝对路径，别依赖客户端的工作目录</td>
                </tr>
                <tr>
                  <td>
                    <code>env</code>
                  </td>
                  <td>
                    <code>MILKTEA_STUDIO_DIR</code>
                  </td>
                  <td>可写目录，可选；不给时默认落在包目录下</td>
                </tr>
              </tbody>
            </table>

            <div className="docrow">
              <div className="seg">
                <button className={os === "win" ? "on" : ""} onClick={() => setOs("win")}>
                  Windows
                </button>
                <button className={os === "posix" ? "on" : ""} onClick={() => setOs("posix")}>
                  macOS / Linux
                </button>
              </div>
              <span className="hint">示例按解压到 {root} 生成，换成你自己的路径即可</span>
            </div>

            <Step n="1" title="先确认入口本身能跑">
              <CodeBlock
                name="MCP 入口自检"
                text={`node ${entry} --version    # 应打印 0.4.0
node ${entry} --help       # 打印可直接复制的 command / args / env`}
                onCopy={copy}
              />
            </Step>

            <Step n="2" title="按客户端写配置">
              <div className="tabs docclienttabs">
                {[
                  ["json", "Claude Code / Cursor / Cline"],
                  ["workbuddy", "WorkBuddy"],
                  ["codex", "Codex"],
                  ["doubao", "豆包客户端"],
                ].map(([id, label]) => (
                  <button key={id} className={`tab${client === id ? " on" : ""}`} onClick={() => setClient(id)}>
                    {label}
                  </button>
                ))}
              </div>

              {client === "json" && (
                <>
                  <p className="doclead">
                    项目根的 <code>.mcp.json</code>（仓库根有 <code>.mcp.json.example</code> 模板）：
                  </p>
                  <CodeBlock name=".mcp.json" text={jsonCfg} onCopy={copy} />
                </>
              )}

              {client === "workbuddy" && (
                <>
                  <p className="doclead">
                    配置写在用户级的 <code>~/.workbuddy/mcp.json</code>，不是项目根的 <code>.mcp.json</code>
                    ——后者是 Claude Code / Cursor 的位置，照抄会配错地方。
                  </p>
                  <CodeBlock name="~/.workbuddy/mcp.json" text={jsonCfg} onCopy={copy} />
                  <div className="docnote">
                    写完还要在客户端顶部的自定义连接器入口点一次<b>「信任」</b>，连接器才会真正加载。
                  </div>
                </>
              )}

              {client === "codex" && (
                <>
                  <p className="doclead">
                    写进 <code>~/.codex/config.toml</code>，启动后用 <code>/mcp</code> 看是否列出 milktea：
                  </p>
                  <CodeBlock name="~/.codex/config.toml" text={tomlCfg} onCopy={copy} />
                </>
              )}

              {client === "doubao" && (
                <>
                  <p className="doclead">自定义连接器走 UI 配置，不写文件：</p>
                  <ol className="doclist">
                    <li>左侧「插件 · 技能 · 伙伴」→ 插件 → 右上角「+ 添加」→ 新建自定义连接器；</li>
                    <li>传输类型选 <code>STDIO</code>（本地进程），名称如 <code>MilkTea</code>；</li>
                    <li>命令填 <code>node</code>，参数填入口 <code>.mjs</code> 的绝对路径；</li>
                    <li>环境变量可加 <code>MILKTEA_STUDIO_DIR</code>；</li>
                    <li>
                      保存后到「我的技能 → 连接器」看「包含的操作」：应能看到 9 个工具。
                      <b>启用开关不等于加载成功</b>，以操作列表为准。
                    </li>
                  </ol>
                  <div className="docnote">
                    自定义连接器只在<b>本地电脑</b>任务里可用，云电脑任务调不到。入口会把工作目录对齐到安装根，
                    相对路径一般也能跑，但客户端行为不一致，统一用绝对路径最稳。
                  </div>
                </>
              )}
            </Step>

            <Step n="3" title="重启并自检">
              重启客户端后调一次 <code>milktea_domains</code>：应返回 image / video / audio 三域，
              且 stats 里 <code>loadErrors: 0</code>。九个工具都在才算接好：
              <code>domains / search / compose / run / gallery / ops / timeline / snapshot / capabilities</code>。
            </Step>
          </section>

          {/* ---------- 3. 验收 ---------- */}
          <section className="docsec" id="verify">
            <h2>验收清单</h2>
            <p className="doclead">接完任何一个宿主，跑这四条。全过说明分发形态没有偷偷改业务规则。</p>
            <ol className="doclist">
              <li>
                <b>正常链路</b>：<code>B-01 + 参考图</code> 产出的 payload 里包含 <code>gentle storybook</code> 与
                <code>denoising_strength: 0.55</code>。
              </li>
              <li>
                <b>非法组合</b>：<code>A-004 + S-012</code> 必须返回 <code>STYLE_NOT_ALLOWED</code>，而不是静默出图。
              </li>
              <li>
                <b>未知编号</b>：<code>S-999</code> 必须报 <code>UNKNOWN_ID</code>。
              </li>
              <li>
                <b>同一编号多目标</b>：<code>target=sd</code> 与 <code>target=flux</code> 的 positive 完全一致，仅 params 不同。
              </li>
            </ol>
          </section>

          {/* ---------- 4. FAQ ---------- */}
          <section className="docsec" id="faq">
            <h2>常见报错</h2>
            <div className="docfaq">
              <Fold title="装完在 skill 列表里看不到" summary="目录不对，或没重启会话">
                <p>
                  先确认装到了当前版本读取的目录：新版是 <code>~/.workbuddy-ai/skills/</code>，旧版是
                  <code>~/.workbuddy/skills/</code>。两个目录并存时以会话实际扫描的那个为准；再不行重启会话。
                </p>
              </Fold>
              <Fold title="只出编号，不出图" summary="没有执行器">
                <p>
                  Skill 包是只读的，本身不发请求。接 MCP 用 <code>milktea_run</code>，或回仓库跑
                  <code>node packages/gateway/src/cli.ts run</code>。
                </p>
              </Fold>
              <Fold title="MCP 连上了但工具列表为空" summary="catalog 校验失败，或没点信任">
                <p>
                  看客户端 stderr：server 启动时 catalog 校验失败会直接退出，先在仓库跑一次
                  <code>validate</code>。WorkBuddy / 豆包 还要在 UI 里点一次「信任」，启用开关不代表工具已加载。
                </p>
              </Fold>
              <Fold title="图出来了，但参数没生效" summary="MCP 未信任，宿主直出">
                <p>
                  宿主退化成自己直出图，绕过了编排。点信任后重跑；仍不行就在系统提示词里重申「payload 必须来自入口」。
                </p>
              </Fold>
              <Fold title="MCP 报 Node 语法错误" summary="版本低于 22.18">
                <p>
                  源码入口与自包含包都要求 Node ≥ 22.18，升级 Node 后重试；升级后仍报错，确认
                  <code>command</code> 指向的是同一个 node。
                </p>
              </Fold>
              <Fold title="改了仓库源码，装好的包没变化" summary="产物要重新构建再复制">
                <p>
                  跑 <code>pnpm build:all</code>，重新把 <code>dist/skill-*</code> 复制到 skills 目录，
                  再重启会话。<code>--version</code> 带 <code>dirty</code> 后缀表示构建时工作区有未提交改动。
                </p>
              </Fold>
            </div>
          </section>

          <div className="docend">
            需要更细的宿主差异（DSH 桥接、千文降级、自研小程序直连内核）？
            <Link href="/providers">先看能力表</Link>，或到
            <a href="https://github.com/027xiguapi/ai-image-prompt-skills/blob/main/docs/01-%E6%8E%A5%E5%85%A5%E6%8C%87%E5%8D%97.md" target="_blank" rel="noreferrer">
              仓库的接入指南 ↗
            </a>
            看完整版。
          </div>
        </div>
      </div>
      {toastView}
    </section>
  );
}

/* ---------- 小组件 ---------- */

function Step({ n, title, children }: { n: string; title: string; children: ReactNode }) {
  return (
    <div className="docstep">
      <div className="docstepnum">{n}</div>
      <div className="docstepbody">
        <h3>{title}</h3>
        <div className="docsteptext">{children}</div>
      </div>
    </div>
  );
}

function CodeBlock({
  text,
  name,
  onCopy,
  winText,
  os,
}: {
  text: string;
  name: string;
  onCopy: (text: string, name: string) => void;
  winText?: string;
  os?: Os;
}) {
  const shown = winText && os === "win" ? winText : text;
  return (
    <div className="doccode">
      <div className="doccodebar">
        <span>{name}</span>
        <button type="button" onClick={() => onCopy(shown, name)}>
          复制
        </button>
      </div>
      <pre>
        <code>{shown}</code>
      </pre>
    </div>
  );
}
