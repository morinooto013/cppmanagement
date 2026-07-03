import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const bodySchema = z.object({ challengeId: z.string().uuid() });

export async function POST(req: NextRequest) {
  let body: unknown;
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "参数错误" }, { status: 400 });

  try {
    const { db, schema } = await import("@/lib/db");
    const { eq } = await import("drizzle-orm");

    const [cp] = await db.select().from(schema.challengePosts)
      .where(eq(schema.challengePosts.id, parsed.data.challengeId)).limit(1);
    if (!cp) return NextResponse.json({ error: "找不到该新人任务记录" }, { status: 404 });
    if (cp.imported && cp.importedCreatorId) {
      return NextResponse.json({ id: cp.importedCreatorId, alreadyImported: true });
    }

    // 看大表里是否已有该邮箱
    const existing = await db.select({ id: schema.creators.id })
      .from(schema.creators)
      .where(eq(schema.creators.email, cp.email)).limit(1);

    let creatorId: string;
    if (existing.length) {
      creatorId = existing[0].id;
    } else {
      const [inserted] = await db.insert(schema.creators)
        .values({ email: cp.email, status: "pending", source: "manual" })
        .returning({ id: schema.creators.id });
      creatorId = inserted.id;
    }

    await db.update(schema.challengePosts)
      .set({ imported: true, importedCreatorId: creatorId, updatedAt: new Date() })
      .where(eq(schema.challengePosts.id, cp.id));

    return NextResponse.json({ id: creatorId, alreadyImported: false }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "操作失败" }, { status: 500 });
  }
}
