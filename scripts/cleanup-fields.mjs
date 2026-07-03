// 一次性字段清理脚本。
// 作用：
//   1. 合并 discord id → Discord账号（仅当 Discord账号为空且 discord id 有值）
//   2. 从每个创作者 data 里删除「测试备注字段」「discord id」
//   3. 从 form_fields 登记表移除这两个字段
// 用法：
//   预览： node scripts/cleanup-fields.mjs
//   执行： node scripts/cleanup-fields.mjs --apply
import { config } from "dotenv";
import postgres from "postgres";

// 优先读 .env.local（Next.js 约定），回退 .env
config({ path: ".env.local" });
config();

const APPLY = process.argv.includes("--apply");
const DEAD_FIELDS = ["测试备注字段", "discord id"];
const DISCORD = "Discord账号";
const SRC = "discord id";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL 未配置");
  process.exit(1);
}
const sql = postgres(url, { prepare: false, max: 3 });

function norm(v) {
  return String(v ?? "").trim();
}

const rows = await sql`SELECT id, name, data FROM creators`;
let merged = 0, cleaned = 0;
const mergeSamples = [];

for (const r of rows) {
  const data = r.data ?? {};
  let changed = false;

  // 合并：Discord账号 为空 且 discord id 有值
  const discordVal = norm(data[DISCORD]);
  const srcVal = norm(data[SRC]);
  if (!discordVal && srcVal) {
    data[DISCORD] = srcVal;
    merged++;
    if (mergeSamples.length < 10) mergeSamples.push(`${r.name}: Discord账号 ← "${srcVal}"`);
    changed = true;
  }

  // 删除死字段
  for (const k of DEAD_FIELDS) {
    if (k in data) { delete data[k]; changed = true; }
  }

  if (changed) {
    cleaned++;
    if (APPLY) {
      await sql`UPDATE creators SET data = ${sql.json(data)}, updated_at = now() WHERE id = ${r.id}`;
    }
  }
}

// 删除 form_fields 登记
let fieldRows = await sql`SELECT key, label FROM form_fields WHERE key IN ${sql(DEAD_FIELDS)}`;
if (APPLY && fieldRows.length) {
  await sql`DELETE FROM form_fields WHERE key IN ${sql(DEAD_FIELDS)}`;
}

console.log(`\n=== ${APPLY ? "已执行" : "预览（未改动，加 --apply 才执行）"} ===`);
console.log(`创作者总数: ${rows.length}`);
console.log(`合并 discord id → Discord账号: ${merged} 人`);
if (mergeSamples.length) console.log("  示例:\n    " + mergeSamples.join("\n    "));
console.log(`受影响（合并或删字段）的创作者行: ${cleaned}`);
console.log(`form_fields 待移除登记: ${fieldRows.map(f => f.key).join(", ") || "(无)"}`);

await sql.end();
