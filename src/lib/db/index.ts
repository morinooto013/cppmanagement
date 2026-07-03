import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  // 在未配置数据库时给出清晰提示,而不是在运行时抛出晦涩错误。
  console.warn(
    "[db] DATABASE_URL 未设置。数据库相关功能将不可用,请在 .env.local 中配置 Supabase 连接串。"
  );
}

// 用全局单例缓存连接,避免 Next.js 开发模式热重载反复创建客户端导致连接泄漏。
const globalForDb = globalThis as unknown as {
  pgClient?: ReturnType<typeof postgres>;
};

const client =
  globalForDb.pgClient ??
  postgres(connectionString ?? "", {
    prepare: false, // 兼容 Supabase transaction pooler
    max: 5, // 连接池大小:允许并发查询,避免单连接被长任务(如同步)占满后全部排队
    idle_timeout: 20, // 空闲 20s 后释放连接
    connect_timeout: 15, // 建连超时 15s
  });

if (process.env.NODE_ENV !== "production") {
  globalForDb.pgClient = client;
}

export const db = drizzle(client, { schema });
export { schema };
