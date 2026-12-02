/**
 * drizzle-kit 配置。
 *
 * drizzle-kit 不会自动读 .env.local，这里手动解析一下，
 * 保证 `pnpm --filter @milktea/web db:*` 直接用项目里的连接串。
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "drizzle-kit";

function loadEnvLocal(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const file of [".env.local", ".env"]) {
    try {
      const text = readFileSync(resolve(process.cwd(), file), "utf8");
      for (const line of text.split(/\r?\n/)) {
        const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
        if (!m) continue;
        let value = m[2].trim();
        if (
          (value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))
        ) {
          value = value.slice(1, -1);
        }
        env[m[1]] ??= value;
      }
    } catch {
      // 没有该文件就跳过
    }
  }
  return env;
}

const url = process.env.DATABASE_URL?.trim() || loadEnvLocal().DATABASE_URL?.trim();

if (!url) {
  throw new Error("缺少 DATABASE_URL：请先在 packages/web/.env.local 里配置 PostgreSQL 连接串");
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./lib/server/schema.ts",
  out: "./drizzle",
  dbCredentials: { url },
  verbose: true,
  strict: false,
});
