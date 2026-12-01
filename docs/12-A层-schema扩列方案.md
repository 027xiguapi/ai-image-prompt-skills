# 12 · A 层缺口 Schema 扩列方案（风格库 / 主题色 / 激活矩阵）

> 范围：只补 **数据槽位 + 编排渲染挂接**，对齐 handraw-style 的风格编号库、主题色库与模型激活矩阵。
> 不含 B 层 Agent 工作流（封面设计、长文配图、摄影企划、海报模板、风格融合、商业分析等），也不含 C 层入库/社区集成。
> 依据：现有内核链路 `Selection → resolver → rule-engine → SemanticInstruction → pipeline → builder`，所有改动沿这条链路下沉，不新增并行链路。

## 1. 现状回顾（改动前必须对齐的事实）

现有图片域 catalog 六类实体，全部一码一文件、数据驱动：

| 实体 | 目录 | 前缀 | 类型 | 挂接位置 |
| --- | --- | --- | --- | --- |
| Action 动作 | `actions/` | `A-` | `ActionItem` | `allows` 能力白名单 + `runtime` |
| Style 风格 | `styles/` | `S-` | `StyleItem` | pipeline `promptProcessor` 直接 `positive.push(style.en)` |
| Spec 规格 | `specs/` | `SP-` | `SpecItem` | `specProcessor` 写 `ctx.params` |
| Param 参数 | `params/` | `P-` | `ParamItem` | `paramProcessor` 覆盖 `ctx.params` |
| Constraint 约束 | `constraints/` | `K-` | `ConstraintItem` | `constraintProcessor` 拆正/负向 |
| Bundle 预设包 | `bundles/` | `B-` | `BundleItem` | `expandBundle` 提供默认值 |

关键既有约定（扩列不能破坏）：

- 编号只做标识，含义写在 `zh/tags`；号码永不复用，下线走 `deprecated/archived`。
- `compose()` 只产 payload，不发请求；`build()` 只把语义片段翻译成目标模型请求体。
- `allows` 是动作级能力闸门：`style/spec/param/constraint/referenceImage` 五个布尔，未允许的片段要么拒绝要么告警忽略。
- 双语必须等价：`zh` 给人看，`en`（以及新增的 `traitsEn`）直接喂模型。
- 加载期结构错误进 `loadErrors`，非空则 CLI 非零退出、MCP 拒绝启动，不允许带坏数据服务。

## 2. 扩列总览

| 缺口 | 现状 | 目标 | 落地形态 |
| --- | --- | --- | --- |
| 风格库 | 仅 13 个本地预设 `S-001~013`，无作者/特征/旧编号字段 | 可承载上游 365/372 风格，保留双编号（`FA-001` ↔ `#083`）、参考作者、中英特征 | 复用 `styles/` 目录与 `styles` Map，扩字段 + 放宽风格前缀为多前缀 |
| 主题色库 | 无颜色槽位，`K-03` 仍是禁止文字 | 36 种 `C-01~C-36`，支持主色 + 点缀色双槽位，带色值与中英提示词 | 新增实体 `colors/` + `colors` Map + 前缀 `C-` |
| 激活矩阵 | 无模型能力标定，统一按 `style.en` 灌提示词 | 按模型 × 风格标定名称/特征激活档位，未知模型安全回退垫图兜底 | 新增 `catalog/references/model_capabilities.json`，pipeline 改为激活感知渲染 |

三块共享同一套加载/校验/序列化/检索机制，不另起炉灶。

## 3. 风格库 Schema

### 3.1 `StyleItem` 扩字段（`kernel/src/types.ts`）

在现有 `id/name/zh/en/tags/status/note/family/weight/preview` 基础上新增：

```ts
export interface StyleItem extends ItemBase {
  family?: string;
  weight?: number;
  preview?: string;

  // —— A 层新增（全部可选，旧 S- 预设不填也合法）——
  /** 参考作者 / 风格名，如 "Yuko Shimizu"；强名称激活时随名称一起输出 */
  reference?: string;
  /** 中文核心特征，逐字取自上游，禁止压缩改写 */
  traits?: string;
  /** 英文核心特征，与 traits 语义等价，直接喂模型 */
  traitsEn?: string;
  /** 上游传统数字编号，如 "083"（FA-001 ↔ #083），仅溯源与画廊展示 */
  legacyNo?: string;
}
```

### 3.2 编号与目录

- 目录仍为 `styles/`，一码一文件；本地预设保留 `S-` 前缀，上游风格使用其原前缀 `FA-/FB-/FC-/FD-/FE-/FF-/FG-/FH-/FI-`。
- 前缀校验从「单前缀 startsWith」改为「前缀数组命中」。`DomainPrefixes.style` 由字符串改为数组（见 §7.1），加载器任一前缀命中即合法。
- 编号全局唯一、永不复用；上游编号与本地 `S-` 编号不允许混用同一文件。

### 3.3 风格条目 JSON 样例

```json
{
  "id": "FD-001",
  "name": "Dynamic East-Asian Ink Editorial",
  "zh": "流动墨线、东方笔意、强动作、现代 Editorial",
  "en": "flowing ink line, oriental brushwork, strong motion, modern editorial",
  "family": "FD",
  "reference": "Yuko Shimizu",
  "traits": "流动墨线、东方笔意、强动作、现代 Editorial；保留明显手绘笔压、停顿与轻微不齐整感；线条带书写性与留白意识，衣褶、发丝和姿势顺势流动",
  "traitsEn": "flowing ink line, oriental brushwork, expressive motion, editorial rhythm; visible hand-drawn pressure pauses and slight unevenness; calligraphic line with negative space; folds, hair and poses flow along the gesture",
  "legacyNo": "083",
  "preview": "styles/FD/FD-001.webp",
  "tags": ["东方", "水墨", "编辑插画", "动作"],
  "status": "active"
}
```

### 3.4 与上游字段映射

| 上游 STYLES.md / 风格表字段 | 本地字段 |
| --- | --- |
| `FD-001` 分组编号 | `id` |
| `Dynamic East-Asian Ink Editorial` | `name` |
| `#083` | `legacyNo` |
| `参考: Yuko Shimizu` | `reference` |
| 「查看核心特征」中文段 | `traits` |
| 英文特征段（`*_en` 表） | `traitsEn` |
| 预览图 `images/individual/FD/FD-001.webp` | `preview`（入库时落到 `references/` 或包内 gallery） |

## 4. 主题色 Schema

### 4.1 新增 `ColorItem`（`kernel/src/types.ts`）

```ts
export interface ColorItem extends ItemBase {
  /** 色系分组：blue / green / red-green / pink-purple / earth / neutral */
  family?: string;
  /** 标准色值，前端取色、纯色底与局部重绘用；可缺省 */
  hex?: string;
  /** 中文配色提示词片段，进入正向提示词 */
  promptZh?: string;
  /** 英文配色提示词片段，进入正向提示词 */
  promptEn?: string;
  /** 样图路径，画廊展示用 */
  preview?: string;
}
```

### 4.2 编号与目录

- 新目录 `colors/`，前缀 `C-`，编号 `C-01~C-36`，三位以内递增，不复用。
- `DomainPrefixes` 新增 `color: "C-"`；加载器新增 `colors: Map<string, ColorItem>`。
- 槽位语义：`colorIds[0]` = 主色，`colorIds[1]` = 点缀色；超过 2 个走告警规则（§8.1），不静默截断。

### 4.3 颜色条目 JSON 样例

```json
{
  "id": "C-01",
  "name": "克莱因蓝",
  "zh": "纯粹之蓝，通向无限",
  "en": "Klein Blue",
  "family": "blue",
  "hex": "#002FA7",
  "promptZh": "主题色：克莱因蓝（Klein Blue）",
  "promptEn": "dominant color: Klein Blue",
  "preview": "colors/C-01.webp",
  "tags": ["蓝系", "科技", "沉静"],
  "status": "active"
}
```

## 5. 激活矩阵 Schema

### 5.1 文件位置

- 图片域：`packages/domain-image/catalog/references/model_capabilities.json`。
- 加载方式与 `rules.json` 同级：`readJson` 读入，结构错误进 `loadErrors`；视频/音频域缺省为空矩阵。

### 5.2 形状（对齐上游，键名做驼峰规范化）

```json
{
  "schema_version": 1,
  "default": {
    "nameActivation": "unknown",
    "traitsActivation": "none",
    "useReferenceImage": true,
    "note": "未标定模型安全回退垫图兜底，保证风格保真"
  },
  "models": {
    "gpt-image-2": {
      "default": { "nameActivation": "strong", "traitsActivation": "weak" },
      "styles": {
        "FA-001": { "nameActivation": "strong" },
        "FG-025": { "nameActivation": "weak", "traitsActivation": "strong" },
        "FI-031": { "nameActivation": "strong", "traitsActivation": "none", "useReferenceImage": false }
      }
    },
    "flux": {
      "default": { "nameActivation": "none", "traitsActivation": "none", "useReferenceImage": true },
      "styles": {}
    }
  }
}
```

### 5.3 枚举与解析优先级

激活档位枚举：`strong | weak | none | unknown`。

单条风格 × 模型的有效策略按以下优先级覆盖（后者覆盖前者）：

1. 全局 `default`
2. `models[model].default`
3. `models[model].styles[styleId]`

解析结果结构（内核内部使用，不写进 catalog 文件）：

```ts
export interface ActivationPolicy {
  nameActivation: ActivationLevel;   // strong | weak | none | unknown
  traitsActivation: ActivationLevel;
  useReferenceImage: boolean;
}
```

### 5.4 档位到渲染动作的映射

| 档位 | 渲染动作 |
| --- | --- |
| 名称 `strong` | 正向写入风格 `name`；若有 `reference`，追加参考作者名 |
| 名称 `weak` | 名称仅写入画廊/meta，不进正向提示词 |
| 名称 `none/unknown` | 不写名称 |
| 特征 `strong` | 正向写入 `traitsEn`（中文场景用 `traits`）；特征必须逐字复制，禁止压缩改写 |
| 特征 `weak/none` | 不写特征 |
| `useReferenceImage=true` | 风格预览图进 `assets.styleReferences`（独立槽位，不覆盖用户身份参考图） |

> 边界：矩阵只存「策略」，真实模型能力需要实测回填；`unknown` 不假设为 `strong`，一律走垫图兜底。

## 6. 类型层改动（`kernel/src/types.ts`）

### 6.1 前缀与 Catalog

```ts
export interface DomainPrefixes {
  action: string;
  style: string[];            // 原为 string；允许多前缀
  spec: string;
  param: string;
  constraint: string;
  bundle: string;
  color: string;              // 新增
}

export interface Catalog {
  // …既有字段不变
  colors: Map<string, ColorItem>;
  /** 模型 × 风格激活矩阵；无标定域为空对象 */
  activation: ActivationMatrix;
}
```

### 6.2 Selection / Instruction / Payload

```ts
export interface Selection {
  // …既有字段不变
  colorIds?: string[];         // 新增：[主色, 点缀色?]
}

export interface SemanticInstruction {
  // …既有字段不变
  colors: ColorItem[];
}

export interface ModelPayload {
  // …既有字段不变
  meta: {
    // …既有字段不变
    colorIds?: string[];
    styleActivation?: Record<string, ActivationPolicy>;  // 便于审计与回放
  };
}
```

### 6.3 能力白名单

`ActionItem.allows`（`Capability = Record<string, boolean>`）新增键 `color`：

```json
"allows": { "style": true, "spec": true, "param": true, "constraint": true, "color": true, "referenceImage": false }
```

不允许配色的动作（抠图/线稿/转码类 `promptless` 动作）`color: false`。

## 7. 各挂接点改动清单

| 文件 | 改动 |
| --- | --- |
| `kernel/src/domain.ts` | `DomainPrefixes` 加 `color`；`BuildContext` 增加 `colors: ColorItem[]` 与 `assets.styleReferences: string[]`；`metaOf` 补 `colorIds`；`basePayload` 透传新槽位 |
| `kernel/src/catalog.ts` | `loadDir` 前缀校验支持数组；新增 `colors` 目录加载；读入 `references/model_capabilities.json`；`validateRefs` 校验颜色引用、矩阵风格编号存在性与枚举合法性；`serializeCatalog/hydrateCatalog/catalogStats` 同步带上 `colors` 与 `activation` |
| `kernel/src/resolver.ts` | 解析 `colorIds` 入 `ResolvedSelection`；未命中编号进 `unknownIds`；`expandBundle` 支持 bundle 携带默认 `colorIds`，显式传参覆盖 |
| `kernel/src/rule-engine.ts` | 新增 `COLOR_NOT_ALLOWED`、`COLOR_TOO_MANY` 规则；动作 `allows.color` 闸门；沿用既有 `UNKNOWN_ID/DEPRECATED_ITEM` 通道 |
| `kernel/src/pipeline.ts` | 新增 `colorProcessor`（顺序见 §7.1）；`promptProcessor` 改为激活感知：按目标模型查矩阵决定写名称/特征/垫图，替换当前无条件 `positive.push(style.en)` |
| `kernel/src/compose.ts` | 组装 `instruction.colors`；把解析出的目标模型带入激活解析；`warnings` 透传激活兜底告警 |
| `gateway/src/argv.ts` | `ID_RE` 增加 `C-`；分类正则新增 `colorIds`；前缀分组注意顺序（`VSP/ASP/SP` 先于 `SP`，`C-` 不与既有前缀互为子串） |
| `gateway/src/core.ts` | `knownIds/selectionIds` 纳入颜色编号；`stats()` 输出 `colors` 计数；检索 `searchCatalog` 命中颜色 `name/zh/en/tags/promptZh/promptEn` |
| 各 `domain-image/src/builders/*` | 从 `ctx.params` 取配色色值、从 `ctx.assets.styleReferences` 取风格垫图；`promptEn/promptZh` 按目标语言落入 `positive`；不认识的颜色键不透传（沿用既有键过滤原则） |
| `kernel/src/export-skill.ts` | 包内枚举实体的五处都要补颜色：`skillMd` 编号表、`references()` 新增 `catalog-colors.md`、`galleryHtml` 的 `DATA` 与筛选项、`promptSpec` 的 `slots/renderOrder/counts`、`resourceManifest` 的 packs 与哈希；激活矩阵随快照内联，保证脱离仓库可校验、可渲染 |
| `scripts/build-skill-bundle.mjs` | bundle 内联 catalog 时把 `colors` / `activation` 一并序列化进 `compose.mjs` 可读的快照，与 `serializeCatalog/hydrateCatalog` 对齐 |

### 7.1 positive 拼装固定顺序（常量，不许模型决定）

沿用 pipeline 顺序常量设计，新链路顺序：

```
action.en（任务名）
 → 风格名称（按激活档位）
 → 风格特征（按激活档位）
 → 主题色 promptEn / promptZh（主色 → 点缀色）
 → constraint.keep（必须保留项）
 → customPrompt（用户补充，永远最后，不覆盖编号语义）
negative：constraint.negative 原样推入
```

## 8. 校验规则与测试清单

### 8.1 新增规则（`rules.json` 可配文案与级别）

| code | 级别 | 触发条件 |
| --- | --- | --- |
| `COLOR_NOT_ALLOWED` | error | 动作 `allows.color=false` 却带了颜色编号 |
| `COLOR_TOO_MANY` | warn | `colorIds` 超过 2 个 |
| `ACTIVATION_FALLBACK` | warn | 模型未标定，风格走垫图兜底（提示保真靠参考图） |

### 8.2 加载期结构校验

- 颜色条目 `id` 前缀 `C-`、`name/zh/en` 非空；`hex` 若非空必须是合法 `#RRGGBB`。
- 矩阵引用的风格编号必须存在于 `styles`；激活档位必须在枚举内；`useReferenceImage` 必须是布尔。
- bundle 引用的颜色编号必须存在；重复编号报错不复用。

### 8.3 单测覆盖（对齐现有 `compose/run/local/studio/mcp` 测试族）

1. 颜色解析：`C-01` 正确入 `instruction.colors`，未知编号进 `UNKNOWN_ID`。
2. 闸门：`allows.color=false` 的动作带颜色 → `COLOR_NOT_ALLOWED` 阻断。
3. 激活优先级：全局默认 → 模型默认 → 风格覆盖，逐级覆盖生效。
4. 激活渲染：`name=strong` 写名称、`traits=strong` 写特征、`none` 不写；垫图进 `styleReferences` 且不覆盖 `referenceImage`。
5. 双槽位：主色/点缀色顺序保持；第 3 个颜色告警不截断。
6. 向后兼容：旧 `S-` 预设与既有 bundle 不加新字段时校验通过、渲染行为不变。
7. 序列化往返：`serialize → hydrate` 后 `colors/activation` 一致，包内 `compose.mjs` 可离线校验。

## 9. 数据灌入脚本（一次性 + 可复跑）

新增 `scripts/import-handraw-styles.mjs`（与既有 `sync-handraw-layouts.mjs` 同风格）：

1. 拉取上游 `STYLES.md` / `styles_200_reorganized.md` / `COLORS.md` / `COLORS_en.md` / `model_capabilities.json`（走 jsDelivr 或 raw，Windows 栈用 `Invoke-WebRequest`，沿用 `fetch-handraw-refs.ps1` 踩坑结论）。
2. 解析为条目，一码一文件落到 `styles/`、`colors/`，矩阵落到 `catalog/references/model_capabilities.json`。
3. `--dry-run` 只对账不写盘；输出 `missing/extra` 计数（对齐 `layouts-prompts.json` 的对账字段风格）。
4. 署名与来源写进 `note` 与 `references/README.md`，保留上游作者与仓库出处。
5. 复跑幂等：已存在且指纹一致则跳过；冲突进报告，不静默覆盖。

> 灌入只迁移「数据与策略」，不迁移上游 Python 入库脚本与社区服务（属 C 层）。

## 10. 分期落地

| 阶段 | 内容 | 验收 |
| --- | --- | --- |
| P1 类型与加载 | `ColorItem`、`colors` Map、矩阵加载、前缀数组、序列化/统计/检索打通；先用 3~5 个样例风格 + 6 个样例颜色跑通链路 | `validate` `ok:true`；既有 88 条回归不破；包内离线校验通过 |
| P2 激活感知渲染 | 矩阵解析优先级、激活档位渲染、`styleReferences` 槽位、颜色 processor 与规则告警 | 激活/颜色单测全绿；`build` 输出 positive 顺序与 §7.1 一致 |
| P3 全量灌入 | 跑灌入脚本对齐上游 365 风格 + 36 色 + 矩阵；画廊/检索/详情面板接入 | 计数与上游对账一致；`verify-skill` / `verify-library-skill` 全项通过 |

## 11. 明确不纳入本方案

- 图文模式开关与固定后缀、15 种情绪预设、editorial 风格命名词典（B 层工作流模板）。
- 封面/长文配图/摄影企划/海报/融合/商业分析等 Agent 编排流程（B 层）。
- 风格/版式/推文的写入式导入器、个人库 fork/校验、社区发帖与画廊上云（C 层）。
- 真实模型实测标定流程：矩阵先以上游数据为准，后续在执行侧回填实测结论。
