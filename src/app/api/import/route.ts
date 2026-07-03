import { NextRequest, NextResponse } from "next/server";
import Papa from "papaparse";
import { z } from "zod";
import { splitCoreAndData } from "@/lib/fields";

const bodySchema = z.object({
  csvText: z.string().min(1),
});

export async function POST(req: NextRequest) {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json(
      { error: "尚未配置 DATABASE_URL,无法保存。请先配置 Supabase 连接串。" },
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
    return NextResponse.json({ error: "缺少 csvText 字段" }, { status: 400 });
  }

  const { data: rows, errors } = Papa.parse<Record<string, string>>(
    parsed.data.csvText,
    { header: true, skipEmptyLines: true, transformHeader: (h) => h.trim() }
  );

  if (errors.length && rows.length === 0) {
    return NextResponse.json({ error: "CSV 解析失败:" + errors[0]?.message }, { status: 400 });
  }

  try {
    const { db, schema } = await import("@/lib/db");
    const { eq } = await import("drizzle-orm");

    let added = 0;
    let updated = 0;
    let skipped = 0;
    const errs: string[] = [];
    const updatedNames: string[] = [];

    for (const row of rows) {
      const entries = Object.entries(row).map(([label, value]) => ({ label, value }));
      const { core, data } = splitCoreAndData(entries);

      try {
        const email = core.email?.trim() || null;

        // 按邮箱查重：邮箱已存在则合并更新，否则新增
        const existing = email
          ? (await db
              .select()
              .from(schema.creators)
              .where(eq(schema.creators.email, email))
              .limit(1))[0]
          : undefined;

        if (existing) {
          // 合并 data：新粘贴的非空值覆盖/补充，空值不清掉原有
          const mergedData = { ...((existing.data as Record<string, unknown>) ?? {}) };
          for (const [k, v] of Object.entries(data)) {
            if (String(v ?? "").trim()) mergedData[k] = v;
          }
          // 核心字段同理：新值非空才覆盖
          await db
            .update(schema.creators)
            .set({
              name: core.name?.trim() ? core.name : existing.name,
              primaryPlatform: core.primaryPlatform?.trim() ? core.primaryPlatform : existing.primaryPlatform,
              followerCount: core.followerCount != null ? core.followerCount : existing.followerCount,
              status: core.status?.trim() ? core.status : existing.status,
              data: mergedData,
              updatedAt: new Date(),
            })
            .where(eq(schema.creators.id, existing.id));
          updated++;
          if (updatedNames.length < 10) updatedNames.push(existing.name ?? email ?? "(无名)");
        } else {
          await db.insert(schema.creators).values({
            name: core.name ?? null,
            email,
            primaryPlatform: core.primaryPlatform ?? null,
            followerCount: core.followerCount ?? null,
            status: core.status ?? "pending",
            data,
            source: "manual",
          });
          added++;
        }

        // 登记新动态字段
        const dynamicKeys = Object.keys(data);
        if (dynamicKeys.length > 0) {
          await db
            .insert(schema.formFields)
            .values(dynamicKeys.map((k, i) => ({ key: k, label: k, sortOrder: i })))
            .onConflictDoNothing({ target: schema.formFields.key });
        }
      } catch (e) {
        skipped++;
        errs.push(`行 ${added + updated + skipped}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    return NextResponse.json(
      { added, updated, skipped, updatedNames, errors: errs.slice(0, 10) },
      { status: 201 }
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "导入失败" },
      { status: 500 }
    );
  }
}
