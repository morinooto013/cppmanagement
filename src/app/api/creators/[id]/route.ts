import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({
  name: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  status: z.string().nullable().optional(),
  primaryPlatform: z.string().nullable().optional(),
  followerCount: z.string().nullable().optional(), // 前端传字符串(可能含"万"),后端解析
  data: z.record(z.string(), z.unknown()).optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let body: unknown;
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "参数错误" }, { status: 400 });

  try {
    const { db, schema } = await import("@/lib/db");
    const { eq } = await import("drizzle-orm");
    const { parseFollowerCount } = await import("@/lib/fields");

    const update: Record<string, unknown> = { updatedAt: new Date() };
    if ("name" in parsed.data) update.name = parsed.data.name;
    if ("email" in parsed.data) update.email = parsed.data.email;
    if ("status" in parsed.data) update.status = parsed.data.status ?? "pending";
    if ("primaryPlatform" in parsed.data) update.primaryPlatform = parsed.data.primaryPlatform;
    if ("followerCount" in parsed.data) {
      const n = parseFollowerCount(parsed.data.followerCount ?? "");
      update.followerCount = n;
    }
    if ("data" in parsed.data) update.data = parsed.data.data;

    await db.update(schema.creators).set(update).where(eq(schema.creators.id, id));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "保存失败" }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const { db, schema } = await import("@/lib/db");
    const { eq } = await import("drizzle-orm");
    await db.delete(schema.creators).where(eq(schema.creators.id, id));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "删除失败" }, { status: 500 });
  }
}
