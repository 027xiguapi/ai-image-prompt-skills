# 11 · 图库 Skill（2040 条视觉资产）

把项目里的三个图库（版式 / 模板 / 案例）打包成一个可安装的 skill，按 handraw-style 的包规格来：SKILL.md 契约 + references 结构化清单 + gallery 单文件画廊 + 包内只读入口。

## 为什么单独做一个包

编号体系解决的是「怎么组合」，图库解决的是「长什么样」。前一个包（`mediaforge-image`）只有 11 动作 / 13 风格，看不了版式也找不到参考作品；图库包补的是**选型阶段**：先看图挑编号，再回编排入口编译。

两层编号是有意的：

| 层 | 编号 | 谁认 |
|---|---|---|
| 图库编号 | `SC-001` / `PH-001` / `CS-0420` | 人、Agent 检索、画廊 |
| 编排编号 | `A-002` / `SP-02` / `S-012` | `bin/compose.mjs`、kernel 校验 |

图库条目自带 `actionId + specId`，所以「挑完编号」可以直接落到一条合法组合上，不用人再翻译一遍。

## 包结构

```
dist/skill-library/            约 60 MB（其中 56 MB 是图）
  SKILL.md                     契约：编号规则、三种模式、调用流程、禁止行为
  meta.json                    条目数 / 资产数 / 体积，供自检
  references/
    library.json               清单与指针（0.6 KB，不含明细）
    library-layout.json        170 条版式索引（96 KB）
    library-template.json      1870 条模板索引（含 1679 条 CS- 案例/样张模板）
    library-case.json          0 条案例索引（无正文样张已全部转模板）
    index.md                   三张分类索引表（24 KB，人读）
  entries/<CODE>.md            2040 份单条详情（标题 / 组合 / 来源 / 许可 / 正文）
  gallery/index.html           单文件画廊（数据内联，file:// 双击即开）
  assets/layouts/              170 张版式图
  assets/cases/<source>/       1679 张案例缩略图（保留上游来源目录）
  bin/compose.mjs              只读编排入口，复用 dist/.skill-bundle 的同一份
```

## 索引与正文为什么分家

第一版把 2040 条连正文塞进一个 1.5 MB 的 `library.json`，Codex 实测一次调用吃掉 **77,786 tokens** —— 它把整份索引读进了上下文。

改成「清单 → 分表 → 单条」三级后，同一个请求降到 **39,822 tokens**：

- `library.json` 只放计数和指针（0.6 KB）；
- 按类型分三份索引，只有批量筛选时才读其中一份；
- 单条详情 `entries/PH-001.md` 约 1 KB，Agent 选一次号只读这一个。

这条经验写进了 SKILL.md 的硬规矩：**不要整份读 library.json**。

## 编号规则

| 前缀 | 类型 | 数量 | 来源 |
|---|---|---|---|
| `SC-` `IG-` `SB-` `IP-` `EC-` | 版式 | 170 | handraw-style 图鉴（社媒卡 24 / 信息图 38 / 漫画分镜 71 / IP 13 / 电商 24） |
| `PH-` 等 9 个前缀 | 模板 | 191 | 8 个公开 prompt 合集，品牌与工作室名已替换成风格描述 |
| `CS-0001`…`CS-1679` | 案例模板 | 1117 | 上游自带 prompt 的作品，正文用上游原文 |
| `CS-xxxx` | 样张转模板 | 562 | 上游无 prompt，看图标注成可复用正文（非上游原文） |

案例的 `actionId/specId` 没有上游依据，按分类给默认映射（插画 → `A-001`/`SP-01`，照片 → `A-002`/`SP-02`，知识图解 → `A-001`/`SP-03`……），映射表在 `scripts/build-library-skill.mjs` 的 `CASE_DEFAULTS`。

## 生成与安装

```bash
pnpm build:skill                  # 先确保只读入口存在（dist/.skill-bundle/bin/compose.mjs）
pnpm build:library                # 生成 dist/skill-library
node scripts/verify-library-skill.mjs    # 14 项自检：条目数 / 编号唯一 / 资产齐全 / 正文齐全 / 官方原文 / 入口联调 / 画廊
```

安装就是把 `dist/skill-library` 整个放进宿主的 skills 目录（Codex 是 `~/.codex/skills/mediaforge-library`），重启会话。

体积提示：60 MB 主要是图。只想要编号和正文、不需要预览图时，删掉 `assets/` 再装，包会降到 4 MB 左右，画廊里图片位置会显示占位。

## 版式原文从哪来

170 条版式的提示词**不是**从标题和描述拼的，而是上游 `LAYOUTS.md` 里的原文，由 `scripts/sync-handraw-layouts.mjs` 抓下来：

```bash
node scripts/sync-handraw-layouts.mjs            # 读 out/handraw-LAYOUTS.md
node scripts/sync-handraw-layouts.mjs --fetch    # 本地没有就去 raw.githubusercontent 拉
```

产物两处：

- `references/layouts-prompts.json`：170 条汇总（`code` / `title` / `category` / `prompt`），带 `missingFromManifest` 与 `extraNotInManifest` 对账字段；
- `references/layouts/<CODE>.md`：一码一份，对齐上游 `skills/handdraw-style-prompter/layouts/<CODE>.md` 的形态，可以直接和上游 diff。

解析做三件事：把上游单元格里的 `<br>` 还原成换行、解掉 HTML 实体（原文里 `&lt;` 这类转义很常见）、剔掉 `查看排版提示词` 这类 UI 文案。跑完会打印分类计数和平均正文长度，`missing` 非 0 就说明上游改了编号，需要人工看。

`build-library-skill.mjs` 优先用这份原文；文件缺失或某条没解析到才回退到「标题 + 描述」拼装，并在单条 `entries/<CODE>.md` 里标明 `提示词：由标题与排版描述生成（非上游原文）`，两种来源一眼可分。

## 案例转模板

1679 条案例：**1117 条带上游 prompt**，另外 **562 条只有图、没有正文**。现在两类都转成了模板条目，共 1679 条 `CS-` 模板，无正文样张清零。

```bash
pnpm convert:cases          # 产出 references/templates/10-cases.json（上游原文，会读图，约一两分钟）
pnpm convert:samples        # 产出 references/templates/11-samples.json（看图标注正文，会读图）
pnpm convert:samples --check  # 只统计
```

### 上游带 prompt 的 1117 条

正文直接用上游原文；`structure` 从 prompt 关键词推断（命中约 9%）；`light` / `palette` 优先看文字，文字没写就用 `sharp` 把图缩到 32px 算平均亮度、对比度、饱和度与色相分布——**100% 都有值，不落默认**。每个字段都记了来源：

```json
"derived": { "structure": "default", "light": "image", "palette": "image" }
```

### 无正文的 562 条（看图标注）

早期版本把这 562 条留在案例里当样张，理由是「只给标题 + 分类 + 画幅等于假模板」。现在改成**逐张看图写正文**：把 562 张图拼成 29 张带编号的联系表，逐格描述主体、风格/媒介、构图、光线、配色，画面里的具体文字原样写进提示词。正文落在 `references/cases/sample-bodies.json`（562 条 code → 正文），再由 `convert:samples` 补上结构/光线/配色/画幅，转成 `11-samples.json`。

正文平均约 92 字，都是看到什么写什么的可复用提示词，不是套「标题 + 分类」拼出来的假模板。`structure` 命中约 62%，`light` / `palette` 100% 有值（正文文字优先，其次读图统计）。`derived.body` 标为「看图标注」，条目正文首行标「正文：看图标注的可复用提示词（非上游原文）」，许可字段写明「图片版权归上游作者；提示词正文为看图标注，非上游原文」——**不要把它当成作者原句引用**。

三条边界：

- 看图标注是描述画面，不是作者标注，`derived` 字段就是给人看这个的；
- 画幅由原图宽高算出，可能与正文冲突（正文写「竖构图」但原图是 1:1）；
- 客户调用时按 `CS-xxxx` 编号走模板路径即可（可直接编译），署名与许可照旧保留。

## 与 handraw-style 的差异

| 维度 | handraw-style | 本包 |
|---|---|---|
| 画风库 | 365–373 种编号 + 参考图 | 不收录，图库只负责版式/模板/案例；画风仍走 `S-001`–`S-013` 或接上游 |
| 版式提示词 | 每型一份 `layouts/SC-001.md` 官方模板 | **已对齐**：170 条全部取自上游 `LAYOUTS.md` 原文，见下节 |
| 主题色 | 36 种 `C-01`–`C-36` | 无对应槽位 |
| 图文模式 | 支持，原句照抄 + 固定后缀 | 无；`K-03` 仍是禁止文字 |
| 模型适配 | `model_capabilities.json` + 垫图兜底 | 无；执行交给宿主工具或 MCP |

要真补齐这四项，得改 kernel 的槽位与规则，不是加数据能解决的，见 `docs/07-参考图库.md` 与上一轮的差距清单。
