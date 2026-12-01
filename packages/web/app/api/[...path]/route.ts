/**
 * 前后端统一在 Next.js：
 * /api/* 全部由这条 Route Handler 处理，实现就在 lib/server/api.ts，
 * 不再起独立 8787 进程、也不做反向代理。
 */
import { handleApi } from "@/lib/server/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (req: Request) => handleApi(req);
export const POST = (req: Request) => handleApi(req);
export const PATCH = (req: Request) => handleApi(req);
export const DELETE = (req: Request) => handleApi(req);
export const OPTIONS = (req: Request) => handleApi(req);
