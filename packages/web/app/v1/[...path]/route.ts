/**
 * OpenAI 兼容入口：外部 SDK 的 base_url 一般就是 https://站点/v1，
 * 请求会打到 /v1/*（不带 /api），这里原样交给同一个 API 内核处理。
 */
import { handleApi } from "@/lib/server/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (req: Request) => handleApi(req);
export const POST = (req: Request) => handleApi(req);
export const OPTIONS = (req: Request) => handleApi(req);
