# 18 · OpenAI 兼容图像接口（/v1）

对外把平台的图像生成能力包成 OpenAI 规则的 HTTP 接口，第三方程序（小程序、脚本、SDK）用一把 API 密钥就能调用，生成结果落进工作台台账并按张扣积分。

代码位置：`packages/web/lib/server/openai-api.ts`（HTTP 层）、`api-keys.ts`（密钥）、`app/v1/[...path]/route.ts`（无 `/api` 前缀的入口）。

## 1. 入口与鉴权

| 端点 | 方法 | 说明 |
| --- | --- | --- |
| `/v1/models` | GET | 当前可用的图像模型 |
| `/v1/models/{id}` | GET | 单个模型 |
| `/v1/images/generations` | POST | 文生图（JSON） |
| `/v1/images/edits` | POST | 图生图（multipart） |

`/api/v1/...` 与 `/v1/...` 是同一套实现，OpenAI SDK 直接把 `base_url` 指到 `https://站点/v1` 即可。

鉴权二选一：

```
Authorization: Bearer sk-mt-xxxxxxxx
x-api-key: sk-mt-xxxxxxxx
```

密钥在网页 `/keys` 自助创建：一把密钥绑一个账号，扣该账号的积分，吊销即刻生效。明文只显示一次，库里只存 SHA-256 摘要。

## 2. 文生图

```bash
curl https://站点/v1/images/generations \
  -H "Authorization: Bearer sk-mt-你的密钥" \
  -H "Content-Type: application/json" \
  -d '{"model":"gpt-image-1","prompt":"一只戴墨镜的柴犬，水彩风","size":"1024x1024","n":1}'
```

返回：

```json
{ "created": 1796214278, "model": "gpt-image-1", "data": [ { "url": "https://站点/api/assets/7f5328b8f589", "revised_prompt": "…" } ] }
```

支持的请求字段：`prompt`（必填，≤4000 字）、`model`、`n`（1–4）、`size`、`response_format`（`url` 默认 / `b64_json`）。`quality`、`style`、`user` 接受但不影响出图。

照上游官方文档原样调用也行，模型名、尺寸、参数名都对得上：

```bash
curl --request POST \
  --url https://站点/v1/images/generations \
  --header 'Authorization: Bearer sk-mt-你的密钥' \
  --header 'Content-Type: application/json' \
  --data '{
    "model": "MiniMax-H3-Image",
    "prompt": "一只橘猫趴在窗台上晒太阳，午后暖光，胶片质感",
    "size": "2720x1536",
    "n": 2,
    "response_format": "url"
  }'
```

响应里 `model` 回显请求写的名字，`data` 数组长度等于 `n`。

## 3. 图生图

两种请求形状都收：OpenAI 的 multipart（上传文件），和上游文档里的 JSON（给图片链接）。

OpenAI 原规则（multipart）：

```bash
curl https://站点/v1/images/edits \
  -H "Authorization: Bearer sk-mt-你的密钥" \
  -F "model=MiniMax-H3-Image" \
  -F "prompt=把这张图改成水彩风格" \
  -F "image=@./input.png"
```

`image` 可给多张（`image` 或 `image[]`），单张上限 20MB。`mask` 目前不参与生成。

照上游官方文档原样调用（JSON + 图片链接）：

```bash
curl --request POST \
  --url https://站点/v1/images/edits \
  --header 'Authorization: Bearer sk-mt-你的密钥' \
  --header 'Content-Type: application/json' \
  --data '{
    "model": "MiniMax-H3-Image",
    "prompt": "把图1里的猫换成图2里的柴犬，保持背景不变",
    "images": [
      {"image_url": "https://example.com/cat.jpg"},
      {"image_url": "https://example.com/dog.png"}
    ],
    "size": "auto",
    "response_format": "url"
  }'
```

- `images` 最多 16 张，元素写 `{"image_url": "…"}`（`{"url": "…"}` 也认），也可以直接给字符串；支持 http(s) 公网链接与 `data:image/…;base64,…` 内联数据，单张上限 30MB。参考图会先下载/解码到临时文件，再随请求转成 data URI 发给上游。
- 图按出现顺序编号为"图1、图2…"，所以 prompt 里可以直接写"图1""图2"。
- `size` 写 `auto` 时原样交给上游决定，落库时按方图规格记录。

## 3.1 流式输出（stream）

请求里加 `"stream": true`，响应变成 `text/event-stream`，每生成完一张就推一条事件，不用等全部出完：

```bash
curl -N https://站点/v1/images/generations \
  -H "Authorization: Bearer sk-mt-你的密钥" \
  -H "Content-Type: application/json" \
  -d '{"model":"MiniMax-H3-Image","prompt":"一只橘猫","size":"2720x1536","n":3,"stream":true}'
```

事件结构：文生图前缀 `image_generation`，图片编辑前缀 `image_edit`。

| 事件 | 时机 |
| --- | --- |
| `image_generation.partial_succeeded` | 某一张出图成功（编辑为 `image_edit.partial_succeeded`） |
| `image_generation.partial_failed` | 某一张失败，带 `index`、`code`、`message`，不影响其余张 |
| `image_generation.completed` | 全部结束，带 `success_count` / `failed_count` |
| `error` | 一张都没成时的整体失败 |

每条事件由 `event: <name>` 与 `data: <json>` 两行组成，事件之间空一行，`data` 里带 `type` 字段：

```text
event: image_generation.partial_succeeded
data: {"type":"image_generation.partial_succeeded","index":0,"url":"https://站点/api/assets/7f5328b8f589","revised_prompt":"一只橘猫","model":"MiniMax-H3-Image"}
```

- 成功事件按 `response_format` 给 `url` 或 `b64_json`，与普通响应一致。
- 按张扣费：成功一张扣一张，失败不扣，总数等于 `completed` 里的 `success_count`。
- 鉴权、模型名、余额、限流这些校验仍在流开始之前；校验不通过照旧返回普通 JSON 错误体（HTTP 4xx），不会先开流再报错。


## 4. 模型与尺寸

- 模型名：`GET /v1/models` 列的是执行器目标（如 `minimax-h3`）；也可以直接写配置里 `model` 字段的厂商名（如 `MiniMax-H3-Image`），大小写、`-`/`_`/空格差异都能对上。
- 兼容写法：`dall-e-3`、`gpt-image-1`、`dall-e-2`、`image-1`、`default` 自动落到默认执行器。
- 尺寸：任意 `宽x高` 会按宽高比落到内置规格 —— `1024x1024`→SP-01、`1024x1536`→SP-02、`1024x1280`→SP-05、`1024x1792`/`1080x1920`→SP-03、`1536x1024`/`1920x1080`→SP-04。256–4096 之间的合法 `宽x高`（如 `2720x1536`）会原样透传给上游，规格只用来定比例与格式；`auto` 也原样传给上游。
- 出图直链：响应里的 `url` 形如 `https://站点/api/assets/<id>`，可跨域直接访问，同一 id 字节不变（长缓存）。
- `n`：当前实现是按 `n` 循环调上游 n 次（上游单次总是取 1 张），所以出图数、耗时、扣费都随 `n` 线性增长。

## 5. 计费

- 每张 2 积分（`API_IMAGE_COST`），成功后才扣，失败不扣。
- 余额不足直接 402 `insufficient_credits`，不会先出图再欠费。
- 单密钥限流：每分钟 30 次。

## 6. 错误码

统一 OpenAI 错误体：`{"error":{"message","type","code","param"}}`。

| HTTP | code | 场景 |
| --- | --- | --- |
| 400 | `missing_prompt` / `prompt_too_long` | prompt 缺失或过长 |
| 400 | `model_not_found` | 模型名不认识（message 里带可用列表） |
| 400 | `image_required` | 该模型只挂图生图动作，纯文生图不可用 |
| 401 | `missing_api_key` / `invalid_api_key` | 没带密钥 / 密钥失效 |
| 402 | `insufficient_credits` | 积分不足 |
| 429 | `rate_limit_exceeded` | 超过每分钟 30 次 |
| 502 | `generation_failed` | 上游报错 |
| 503 | `upstream_unavailable` | 没有配置真实执行器，或密钥缺失 |

只有 mock 执行器时，接口一律 503，不返回占位 SVG。

## 7. 上游怎么配

模型来自 `milktea.config.json` 的 `executors`，`targets` 写平台能力表里的目标名（`minimax-h3` / `dsh-images` / `gemini-*` 等自定义名只要在动作 runtime 里也一致）：

```json
{
  "executors": [
    {
      "type": "http",
      "id": "minimax",
      "targets": ["minimax-h3"],
      "media": ["image"],
      "baseUrl": "https://api.example.com/v1",
      "apiKey": "env:MINIMAX_API_KEY",
      "model": "image-01",
      "flavor": "openai-images"
    },
    { "type": "mock" }
  ]
}
```

注意：执行器能不能跑某个动作，取决于该动作的 `runtime` 列表（见 `packages/domain-image/catalog/actions/*.json`）。`minimax-h3` 目前只挂在 `A-002`（图生图）上，所以纯文生图要换一个 runtime 里有 `t2i` 动作的目标。
