import { db, schema } from "@/lib/db";
import { eq, sql } from "drizzle-orm";
import { readSheet } from "@/lib/google/sheets";
import { splitCoreAndData, matchCoreField } from "@/lib/fields";

/**
 * 通用同步：把 Sheet 每行当成一个创作者 upsert（用于创作者信息表）。
 */
export async function syncFromSheet() {
  const [run] = await db.insert(schema.syncRuns).values({ status: "running" }).returning();

  try {
    const { headers, rows } = await readSheet();

    const dynamicHeaders = headers.filter((h) => h && !matchCoreField(h) && h !== "__rowId");
    if (dynamicHeaders.length > 0) {
      await db
        .insert(schema.formFields)
        .values(dynamicHeaders.map((h, i) => ({ key: h, label: h, sortOrder: i })))
        .onConflictDoNothing({ target: schema.formFields.key });
    }

    let added = 0, updated = 0;

    for (const row of rows) {
      const rowId = row.__rowId;
      const entries = Object.entries(row)
        .filter(([k]) => k !== "__rowId")
        .map(([label, value]) => ({ label, value }));
      const { core, data } = splitCoreAndData(entries);

      const existing = rowId
        ? await db.select({ id: schema.creators.id }).from(schema.creators)
            .where(eq(schema.creators.sourceRowId, rowId)).limit(1)
        : [];

      if (existing.length > 0) {
        await db.update(schema.creators).set({
          name: core.name ?? null,
          email: core.email ?? null,
          primaryPlatform: core.primaryPlatform ?? null,
          followerCount: core.followerCount ?? null,
          status: core.status ?? undefined,
          data: data as Record<string, unknown>,
          updatedAt: new Date(),
        }).where(eq(schema.creators.id, existing[0].id));
        updated++;
      } else {
        await db.insert(schema.creators).values({
          name: core.name ?? null,
          email: core.email ?? null,
          primaryPlatform: core.primaryPlatform ?? null,
          followerCount: core.followerCount ?? null,
          status: core.status ?? "pending",
          data: data as Record<string, unknown>,
          source: "google_sheet",
          sourceRowId: rowId,
        });
        added++;
      }
    }

    await db.update(schema.syncRuns).set({
      finishedAt: new Date(), status: "success",
      rowsSeen: rows.length, rowsAdded: added, rowsUpdated: updated,
    }).where(eq(schema.syncRuns.id, run.id));

    return { ok: true, rowsSeen: rows.length, added, updated };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await db.update(schema.syncRuns).set({
      finishedAt: new Date(), status: "error", error: message,
    }).where(eq(schema.syncRuns.id, run.id));
    throw e;
  }
}

/**
 * 投稿同步：读 A:D 四列，按 D 列分流。
 * - D = 「新規メンバー向けチャレンジ」→ challenge_posts 表
 * - 其余（毎月のSNS投稿 或空值）→ 创作者大表的月度投稿
 * 同时修正大表：清除因历史同步混入的新人任务投稿链接。
 */
export async function syncPostsFromSheet() {
  const creds = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON!);
  const { google } = await import("googleapis");
  const auth = new google.auth.GoogleAuth({
    credentials: creds,
    scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
  });
  const sheets = google.sheets({ version: "v4", auth });

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: process.env.GOOGLE_SHEET_ID,
    range: "'第 1 张表单回复'!A:D",
  });

  const [, ...rows] = res.data.values ?? [];
  const CHALLENGE = "新規メンバー向けチャレンジ";

  // 分流聚合
  const monthlyByEmail = new Map<string, Record<string, string[]>>(); // 月度
  const challengeByEmail = new Map<string, Record<string, string[]>>(); // 新人任务
  const seenMonthKeys = new Set<string>();

  for (const row of rows) {
    const ts = (row[0] ?? "").trim();
    const email = (row[1] ?? "").trim().toLowerCase();
    const link = (row[2] ?? "").trim();
    const type = (row[3] ?? "").trim();
    if (!email || !link) continue;

    const m = ts.match(/\d{4}-(\d{1,2})-/);
    if (!m) continue;
    const month = parseInt(m[1], 10);
    if (month < 1 || month > 12) continue;
    const monthKey = `${month}月`;

    if (type === CHALLENGE) {
      if (!challengeByEmail.has(email)) challengeByEmail.set(email, {});
      const rec = challengeByEmail.get(email)!;
      if (!rec[monthKey]) rec[monthKey] = [];
      rec[monthKey].push(link);
    } else {
      const postKey = `${monthKey}投稿`;
      seenMonthKeys.add(postKey);
      if (!monthlyByEmail.has(email)) monthlyByEmail.set(email, {});
      const rec = monthlyByEmail.get(email)!;
      if (!rec[postKey]) rec[postKey] = [];
      rec[postKey].push(link);
    }
  }

  function mergeLinks(existing: unknown, newLinks: string[]): string {
    const set = new Set(
      String(existing ?? "").split("\n").map(s => s.trim()).filter(Boolean)
    );
    for (const l of newLinks) set.add(l);
    return [...set].join("\n");
  }

  // ── 1. 同步月度投稿到创作者大表 ──────────────────────────────────────
  if (seenMonthKeys.size > 0) {
    await db.insert(schema.formFields)
      .values([...seenMonthKeys].sort((a, b) => parseInt(a) - parseInt(b))
        .map(key => ({ key, label: key, sortOrder: 20 + parseInt(key) })))
      .onConflictDoNothing({ target: schema.formFields.key });
  }

  // 收集所有新人任务链接集合（用于修正：从大表移除这些链接）
  const allChallengeLinks = new Set<string>();
  for (const monthData of challengeByEmail.values()) {
    for (const links of Object.values(monthData)) links.forEach(l => allChallengeLinks.add(l));
  }

  let monthlyUpdated = 0, monthlyNotFound = 0;
  for (const [email, postData] of monthlyByEmail) {
    const found = await db.select({ id: schema.creators.id, data: schema.creators.data })
      .from(schema.creators).where(sql`lower(${schema.creators.email}) = ${email}`).limit(1);
    if (!found.length) { monthlyNotFound++; continue; }

    const existing = (found[0].data ?? {}) as Record<string, unknown>;
    const newData: Record<string, unknown> = { ...existing };

    // 更新月度投稿（去重追加）
    for (const [key, links] of Object.entries(postData)) {
      newData[key] = mergeLinks(existing[key], links);
    }
    // 修正：从所有月度投稿列中剔除新人任务链接
    for (const key of Object.keys(newData)) {
      if (/^\d+月投稿$/.test(key)) {
        const cleaned = String(newData[key] ?? "").split("\n")
          .map(s => s.trim()).filter(s => s && !allChallengeLinks.has(s));
        newData[key] = cleaned.join("\n");
      }
    }

    await db.update(schema.creators)
      .set({ data: newData, updatedAt: new Date() })
      .where(eq(schema.creators.id, found[0].id));
    monthlyUpdated++;
  }

  // 也对未出现在本次月度同步但在大表中的创作者做修正（清除历史混入）
  if (allChallengeLinks.size > 0) {
    const allCreators = await db.select({ id: schema.creators.id, data: schema.creators.data })
      .from(schema.creators);
    for (const c of allCreators) {
      const data = (c.data ?? {}) as Record<string, unknown>;
      let changed = false;
      const newData: Record<string, unknown> = { ...data };
      for (const key of Object.keys(newData)) {
        if (/^\d+月投稿$/.test(key)) {
          const cleaned = String(newData[key] ?? "").split("\n")
            .map(s => s.trim()).filter(s => s && !allChallengeLinks.has(s));
          const joined = cleaned.join("\n");
          if (joined !== newData[key]) { newData[key] = joined; changed = true; }
        }
      }
      if (changed) {
        await db.update(schema.creators).set({ data: newData, updatedAt: new Date() })
          .where(eq(schema.creators.id, c.id));
      }
    }
  }

  // ── 2. 同步新人任务到 challenge_posts ────────────────────────────────
  let challengeUpserted = 0;
  for (const [email, monthData] of challengeByEmail) {
    const existing = await db.select()
      .from(schema.challengePosts).where(eq(schema.challengePosts.email, email)).limit(1);

    const existingMonths = (existing[0]?.postsByMonth ?? {}) as Record<string, string>;
    const newMonths: Record<string, string> = { ...existingMonths };
    for (const [monthKey, links] of Object.entries(monthData)) {
      newMonths[monthKey] = mergeLinks(existingMonths[monthKey], links);
    }

    if (existing.length) {
      await db.update(schema.challengePosts)
        .set({ postsByMonth: newMonths, updatedAt: new Date() })
        .where(eq(schema.challengePosts.email, email));
    } else {
      await db.insert(schema.challengePosts).values({ email, postsByMonth: newMonths });
    }
    challengeUpserted++;
  }

  return {
    ok: true,
    rowsSeen: rows.length,
    monthlyUpdated,
    monthlyNotFound,
    challengeUpserted,
  };
}
