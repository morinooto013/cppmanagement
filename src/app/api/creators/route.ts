import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

// 与解析预览 UI 对齐:每个字段带 label/value/coreKey。
const fieldSchema = z.object({
  label: z.string(),
  value: z.string(),
  coreKey: z.string().nullable(),
});

const bodySchema = z.object({
  fields: z.array(fieldSchema).min(1, "至少需要一个字段"),
  source: z.enum(["paste", "manual"]).default("paste"),
  // 保存模式：new=强制新增；updateId=更新指定人；缺省=按邮箱去重（旧行为）
  mode: z.enum(["new", "update"]).optional(),
  updateId: z.string().uuid().optional(),
});

export async function POST(req: NextRequest) {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json(
      { error: "尚未配置 DATABASE_URL,无法保存。请先在 .env.local 配置 Supabase 连接串。" },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "参数错误" }, { status: 400 });
  }

  try {
    const { db, schema } = await import("@/lib/db");
    const { parseFollowerCount } = await import("@/lib/fields");

    // 把字段拆成核心列 + 动态 data,并登记未知字段到 form_fields。
    const core: Record<string, unknown> = {};
    const data: Record<string, unknown> = {};
    const dynamicLabels: string[] = [];

    for (const f of parsed.data.fields) {
      if (!f.value?.trim()) continue;
      if (f.coreKey === "followerCount") {
        const n = parseFollowerCount(f.value);
        if (n != null) core.followerCount = n;
      } else if (f.coreKey) {
        core[f.coreKey] = f.value.trim();
      } else {
        data[f.label] = f.value.trim();
        dynamicLabels.push(f.label);
      }
    }

    // 决定目标记录：
    //  mode=update + updateId → 更新指定人
    //  mode=new → 强制新增
    //  缺省 → 按邮箱查重（旧行为，兼容批量导入等）
    const { eq } = await import("drizzle-orm");
    const email = (core.email as string)?.trim() || null;

    let existing: typeof schema.creators.$inferSelect | undefined;
    if (parsed.data.mode === "update" && parsed.data.updateId) {
      existing = (await db
        .select()
        .from(schema.creators)
        .where(eq(schema.creators.id, parsed.data.updateId))
        .limit(1))[0];
    } else if (parsed.data.mode === "new") {
      existing = undefined; // 强制新增
    } else if (email) {
      existing = (await db
        .select()
        .from(schema.creators)
        .where(eq(schema.creators.email, email))
        .limit(1))[0];
    }

    let inserted: typeof schema.creators.$inferSelect;
    let wasUpdated = false;

    if (existing) {
      // 合并 data：新粘贴的非空值覆盖/补充，空值不动原有
      const mergedData = { ...((existing.data as Record<string, unknown>) ?? {}) };
      for (const [k, v] of Object.entries(data)) {
        if (String(v ?? "").trim()) mergedData[k] = v;
      }
      [inserted] = await db
        .update(schema.creators)
        .set({
          name: (core.name as string)?.trim() ? (core.name as string) : existing.name,
          email: email ?? existing.email,
          primaryPlatform: (core.primaryPlatform as string)?.trim()
            ? (core.primaryPlatform as string)
            : existing.primaryPlatform,
          followerCount: core.followerCount != null ? (core.followerCount as number) : existing.followerCount,
          status: (core.status as string)?.trim() ? (core.status as string) : existing.status,
          data: mergedData,
          updatedAt: new Date(),
        })
        .where(eq(schema.creators.id, existing.id))
        .returning();
      wasUpdated = true;
    } else {
      [inserted] = await db
        .insert(schema.creators)
        .values({
          name: (core.name as string) ?? null,
          email,
          primaryPlatform: (core.primaryPlatform as string) ?? null,
          followerCount: (core.followerCount as number) ?? null,
          status: (core.status as string) ?? "pending",
          data,
          source: parsed.data.source,
        })
        .returning();
    }

    // 登记新出现的动态字段(已存在则忽略)。
    if (dynamicLabels.length > 0) {
      const { normalizeKey } = await import("@/lib/fields");
      await db
        .insert(schema.formFields)
        .values(
          dynamicLabels.map((label, i) => ({
            key: label,
            label,
            sortOrder: i,
          }))
        )
        .onConflictDoNothing({ target: schema.formFields.key });
      void normalizeKey; // 预留:后续可用归一化键去重
    }

    return NextResponse.json(
      { id: inserted.id, updated: wasUpdated, name: inserted.name },
      { status: wasUpdated ? 200 : 201 }
    );
  } catch (e) {
    console.error("[creators] 保存失败", e);
    return NextResponse.json({ error: "保存失败,请稍后重试" }, { status: 500 });
  }
}
