/**
 * 用户系统 HTTP 层：注册 / 登录 / 会话 / 用户管理（管理员）。
 * 由 lib/server/api.ts 的 handleApi 统一分发，保持「一个 Next 进程、一个 API 内核」的结构。
 */
import {
  UserError,
  createSession,
  createUser,
  deleteSession,
  deleteUser,
  findById,
  findByLogin,
  listAudit,
  listUsers,
  logAction,
  normalizeUserInput,
  publicUser,
  SESSION_MAX_AGE,
  sessionCookie,
  sessionUser,
  touchLogin,
  updateUser,
  verifyPassword,
  type PublicUser,
  type Role,
  type UserInput,
  type UserStatus,
} from "./users";
import { ensureAccount } from "./credits-pg";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "content-type",
  "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
};

function json(status: number, body: unknown, extra?: Record<string, string>): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-cache", ...CORS, ...extra },
  });
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const text = (await request.text()).trim();
  if (!text) return {};
  if (text.length > 1024 * 1024) throw new UserError("请求体超过 1MB", 413);
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new UserError("请求体不是合法 JSON", 400);
  }
}

function dbError(e: unknown): Response {
  if (e instanceof UserError) return json(e.status, { error: e.message });
  const code = (e as { code?: string }).code;
  if (code === "ECONNREFUSED" || code === "ENOTFOUND" || code === "28P01" || code === "3D000" || code === "42P01" || code === "ETIMEDOUT") {
    return json(503, { error: "数据库不可用，请检查 PostgreSQL 服务与 DATABASE_URL 配置" });
  }
  return json(500, { error: `用户服务错误：${(e as Error).message ?? e}` });
}

async function requireAdmin(request: Request): Promise<{ user: PublicUser } | Response> {
  const user = await sessionUser(request);
  if (!user) return json(401, { error: "请先登录" });
  if (user.role !== "admin") return json(403, { error: "需要管理员权限" });
  return { user };
}

const num = (v: string | null, fallback: number, min: number, max: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(Math.max(Math.trunc(n), min), max) : fallback;
};

/** 返回 undefined 表示这条路由不归用户系统处理 */
export async function handleUserApi(request: Request, pathname: string, method: string): Promise<Response | undefined> {
  if (!/^\/(auth|users|audit)(\/|$)/.test(pathname)) return undefined;

  try {
    // ---------- 注册 / 登录 / 会话 ----------
    if (method === "POST" && pathname === "/auth/register") {
      const input = normalizeUserInput(await readJson(request)) as UserInput;
      const user = await createUser(input);
      const token = await createSession(user.id);
      // 开户并赠送初始积分；失败不阻断注册（首次访问钱包时会重试）
      await ensureAccount(user.id).catch(() => undefined);
      await logAction(user.id, "register", user.id, {});
      return json(200, { ok: true, user }, { "set-cookie": sessionCookie(token, SESSION_MAX_AGE) });
    }

    if (method === "POST" && pathname === "/auth/login") {
      const body = await readJson(request);
      const login = String(body.email ?? body.username ?? body.login ?? "").trim();
      const password = String(body.password ?? "");
      if (!login || !password) return json(400, { error: "请输入账号和密码" });
      const row = await findByLogin(login);
      if (!row || !(await verifyPassword(password, row.password_hash))) return json(401, { error: "账号或密码错误" });
      if (row.status !== "active") return json(403, { error: "账号已被停用" });
      await touchLogin(row.id);
      await ensureAccount(row.id).catch(() => undefined);
      const token = await createSession(row.id);
      await logAction(row.id, "login", row.id, {});
      return json(200, { ok: true, user: publicUser(row) }, { "set-cookie": sessionCookie(token, SESSION_MAX_AGE) });
    }

    if (method === "POST" && pathname === "/auth/logout") {
      await deleteSession(request);
      return json(200, { ok: true }, { "set-cookie": `mf_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` });
    }

    if (method === "GET" && pathname === "/auth/me") {
      return json(200, { user: (await sessionUser(request)) ?? null });
    }

    // ---------- 用户管理（管理员） ----------
    if (pathname === "/users" || pathname.startsWith("/users/") || pathname === "/audit") {
      const auth = await requireAdmin(request);
      if (auth instanceof Response) return auth;
      const actor = auth.user;

      if (method === "GET" && pathname === "/users") {
        const url = new URL(request.url);
        const q = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
        const role = url.searchParams.get("role");
        const status = url.searchParams.get("status");
        const page = await listUsers({
          q: q || undefined,
          role: role === "admin" || role === "user" ? (role as Role) : undefined,
          status: status === "active" || status === "disabled" ? (status as UserStatus) : undefined,
          limit: num(url.searchParams.get("limit"), 20, 1, 100),
          offset: num(url.searchParams.get("offset"), 0, 0, 1_000_000),
        });
        return json(200, page);
      }

      if (method === "POST" && pathname === "/users") {
        const input = normalizeUserInput(await readJson(request)) as UserInput;
        const user = await createUser(input);
        await logAction(actor.id, "create", user.id, { username: user.username, role: user.role });
        return json(201, { user });
      }

      if (method === "GET" && pathname === "/audit") {
        const url = new URL(request.url);
        return json(200, { items: await listAudit(num(url.searchParams.get("limit"), 20, 1, 100)) });
      }

      const matched = pathname.match(/^\/users\/([^/]+)$/);
      if (matched) {
        const id = decodeURIComponent(matched[1]);

        if (method === "GET") {
          const user = await findById(id);
          return user ? json(200, { user }) : json(404, { error: "用户不存在" });
        }

        if (method === "PATCH") {
          const patch = normalizeUserInput(await readJson(request), true);
          if (id === actor.id && (patch.role !== undefined || patch.status !== undefined)) {
            return json(400, { error: "不能修改自己的角色或状态" });
          }
          // 不允许把最后一个管理员降级或停用，避免系统无人可管
          if ((patch.role === "user" || patch.status === "disabled") && id !== actor.id) {
            const target = await findById(id);
            if (target?.role === "admin") {
              const stats = await listUsers({ role: "admin", limit: 1, offset: 0 });
              if (stats.total <= 1) return json(400, { error: "不能停用或降级唯一的管理员" });
            }
          }
          const user = await updateUser(id, patch, actor.id);
          return json(200, { user });
        }

        if (method === "DELETE") {
          if (id === actor.id) return json(400, { error: "不能删除自己" });
          const target = await findById(id);
          if (!target) return json(404, { error: "用户不存在" });
          if (target.role === "admin") {
            const stats = await listUsers({ role: "admin", limit: 1, offset: 0 });
            if (stats.total <= 1) return json(400, { error: "不能删除唯一的管理员" });
          }
          await deleteUser(id, actor.id);
          return json(200, { ok: true });
        }
      }
    }

    return json(404, { error: `未知路由 ${method} ${pathname}` });
  } catch (e) {
    return dbError(e);
  }
}
