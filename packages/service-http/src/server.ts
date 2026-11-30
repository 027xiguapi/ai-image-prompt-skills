/**
 * 本地 HTTP API（零依赖，node:http）。
 *
 * 端点：
 *   GET  /health              健康检查 + 三域统计 + 执行器清单
 *   GET  /domains             三个媒体域
 *   GET  /catalog?domain=     编号摘要（前端做下拉时用），不传 domain 返回三域
 *   GET  /search?q=&domain=   检索候选
 *   POST /compose             只编排
 *   POST /generate            编排 + 执行（兼容旧路径 /run）
 *
 * 默认端口 8787，环境变量 PORT / MEDIAFORGE_CONFIG 可覆盖。
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { Domain, Selection } from "@mediaforge/gateway";
import { createGateway } from "@mediaforge/gateway";
import { buildExecutors, loadConfig, ExecutorRouter } from "@mediaforge/kernel";

const PORT = Number(process.env.PORT ?? 8787);
const gw = createGateway();

const broken = [...gw.entries.entries()].filter(([, entry]) => entry.catalog.loadErrors.length > 0);
if (broken.length > 0) {
  console.error("catalog 校验失败，服务不启动：");
  for (const [domain, entry] of broken) for (const err of entry.catalog.loadErrors) console.error(` - [${domain}] ${err}`);
  process.exit(1);
}

const loaded = loadConfig();
const built = buildExecutors(loaded.config);
for (const err of built.errors) console.error("执行器配置错误:", err);
const router = new ExecutorRouter(built.executors);

function json(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body, null, 2);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "content-type",
    "access-control-allow-methods": "GET,POST,OPTIONS",
  });
  res.end(payload);
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 4 * 1024 * 1024) throw new Error("请求体超过 4MB");
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  return JSON.parse(text) as Record<string, unknown>;
}

/** 前端友好的入参 → Selection：兼容 styles / constraints / prompt / image 等旧写法 */
function toSelection(body: Record<string, unknown>): Selection {
  return {
    domain: body.domain as Domain | undefined,
    actionId: body.actionId as string | undefined,
    bundleId: body.bundleId as string | undefined,
    styleIds: (body.styleIds ?? body.styles) as string[] | undefined,
    specId: body.specId as string | undefined,
    paramId: body.paramId as string | undefined,
    constraintIds: (body.constraintIds ?? body.constraints) as string[] | undefined,
    customPrompt: (body.customPrompt ?? body.prompt) as string | undefined,
    referenceImage: (body.referenceImage ?? body.image) as string | undefined,
    firstFrame: body.firstFrame as string | undefined,
    lastFrame: body.lastFrame as string | undefined,
    referenceAudio: (body.referenceAudio ?? body.audio) as string | undefined,
    target: body.target as string | undefined,
    loose: Boolean(body.loose),
  };
}

function catalogOf(domain: Domain) {
  const entry = gw.entries.get(domain);
  if (!entry) return undefined;
  const c = entry.catalog;
  return {
    domain,
    actions: [...c.actions.values()].map((a) => ({ id: a.id, name: a.name, zh: a.zh, allows: a.allows, runtime: a.runtime })),
    styles: [...c.styles.values()].map((s) => ({ id: s.id, name: s.name, zh: s.zh, family: s.family, tags: s.tags })),
    specs: [...c.specs.values()],
    params: [...c.params.values()].map((p) => ({ id: p.id, name: p.name, zh: p.zh })),
    constraints: [...c.constraints.values()].map((x) => ({ id: x.id, name: x.name, zh: x.zh })),
    bundles: [...c.bundles.values()],
  };
}

const server = createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "content-type",
      "access-control-allow-methods": "GET,POST,OPTIONS",
    });
    res.end();
    return;
  }

  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);

  try {
    if (req.method === "GET" && url.pathname === "/health") {
      json(res, 200, {
        ok: true,
        domains: gw.domains,
        stats: gw.stats(),
        executors: router.describe(gw.domains),
        configSource: loaded.source,
        configWarnings: [...loaded.warnings, ...built.errors],
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/domains") {
      json(res, 200, { domains: gw.domains });
      return;
    }

    if (req.method === "GET" && url.pathname === "/catalog") {
      const domain = url.searchParams.get("domain") as Domain | null;
      if (domain) {
        const body = catalogOf(domain);
        json(res, body ? 200 : 404, body ?? { error: `未知媒体域 ${domain}` });
        return;
      }
      json(res, 200, Object.fromEntries(gw.domains.map((d) => [d, catalogOf(d)])));
      return;
    }

    if (req.method === "GET" && url.pathname === "/search") {
      const q = url.searchParams.get("q") ?? "";
      json(res, 200, gw.search(q, { domain: (url.searchParams.get("domain") as Domain | null) ?? undefined, limit: Number(url.searchParams.get("limit") ?? 3) }));
      return;
    }

    if (req.method === "POST" && url.pathname === "/compose") {
      const body = await readBody(req);
      const result = gw.compose(toSelection(body));
      json(res, result.ok ? 200 : 422, result);
      return;
    }

    if (req.method === "POST" && (url.pathname === "/generate" || url.pathname === "/run")) {
      const body = await readBody(req);
      const result = await gw.run(toSelection(body), { executors: built.executors });
      json(res, result.ok ? 200 : 422, result);
      return;
    }

    json(res, 404, { error: `未知路由 ${req.method} ${url.pathname}` });
  } catch (e) {
    json(res, 500, { error: (e as Error).message });
  }
});

server.listen(PORT, () => {
  console.error(`MediaForge api listening on http://127.0.0.1:${PORT}`);
});
