import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const fieldSchema = z.object({
  label: z.string(),
  value: z.string(),
  coreKey: z.string().nullable(),
});
const bodySchema = z.object({ fields: z.array(fieldSchema) });

// 参与查重的身份字段（等级、国家、粉丝数不算）
// coreKey 里：name=ID、email=邮箱；动态字段按 label 比对
const IDENTITY_DYNAMIC = ["X", "YouTube", "TikTok", "Instagram", "其他社媒", "Discord账号"];

/** 归一化：去空白、小写、去掉 URL 的协议/尾部斜杠和查询串，便于比对 */
function norm(v: unknown): string {
  let s = String(v ?? "").trim().toLowerCase();
  if (!s) return "";
  // 链接：去掉协议、www.、尾部斜杠、? 之后的参数
  s = s.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "").replace(/\?.*$/, "");
  return s;
}

export async function POST(req: NextRequest) {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ error: "尚未配置 DATABASE_URL" }, { status: 503 });
  }
  let body: unknown;
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "参数错误" }, { status: 400 });

  // 从粘贴字段里提取身份值
  const incoming: { field: string; value: string }[] = [];
  for (const f of parsed.data.fields) {
    if (!f.value?.trim()) continue;
    if (f.coreKey === "email") incoming.push({ field: "邮箱", value: f.value });
    else if (f.coreKey === "name") incoming.push({ field: "ID", value: f.value });
    else if (!f.coreKey && IDENTITY_DYNAMIC.includes(f.label)) incoming.push({ field: f.label, value: f.value });
  }
  if (incoming.length === 0) return NextResponse.json({ matches: [] });

  try {
    const { db, schema } = await import("@/lib/db");
    const all = await db.select().from(schema.creators);

    // 每个已有创作者，看有没有身份字段和粘贴的撞上
    const matches: { id: string; name: string | null; email: string | null; matchedOn: string[] }[] = [];
    for (const c of all) {
      const data = (c.data ?? {}) as Record<string, unknown>;
      const matchedOn: string[] = [];
      for (const inc of incoming) {
        const nv = norm(inc.value);
        if (!nv) continue;
        if (inc.field === "邮箱" && norm(c.email) === nv) matchedOn.push("邮箱");
        else if (inc.field === "ID" && norm(c.name) === nv) matchedOn.push("ID");
        else if (IDENTITY_DYNAMIC.includes(inc.field) && norm(data[inc.field]) === nv) matchedOn.push(inc.field);
      }
      if (matchedOn.length > 0) {
        matches.push({ id: c.id, name: c.name, email: c.email, matchedOn: [...new Set(matchedOn)] });
      }
    }

    return NextResponse.json({ matches });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "查重失败" }, { status: 500 });
  }
}
