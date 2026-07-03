import type { Creator, FormField, SyncRun, ChallengePost } from "@/lib/db/schema";

/** 有 DATABASE_URL 时用真实数据库,否则返回种子数据,保持接口一致。 */
const hasDatabaseUrl = !!process.env.DATABASE_URL;

// ── 种子数据(只在没配 DATABASE_URL 时用) ──────────────────────────────────
const SEED_CREATORS: Creator[] = [
  {
    id: "1",
    name: "林小雨",
    email: "linxiaoyu@example.com",
    primaryPlatform: "小红书",
    followerCount: 128000,
    status: "active",
    data: { 城市: "上海", 内容方向: "美妆护肤", 微信: "lxy_2024" },
    scrapedPosts: {},
    source: "google_sheet",
    sourceRowId: "row_1",
    createdAt: new Date("2024-01-15"),
    updatedAt: new Date("2024-06-01"),
  },
  {
    id: "2",
    name: "陈大志",
    email: "chendazhi@example.com",
    primaryPlatform: "B站",
    followerCount: 56000,
    status: "active",
    data: { 城市: "北京", 内容方向: "科技数码", 合作意向: "赞助/测评" },
    scrapedPosts: {},
    source: "google_sheet",
    sourceRowId: "row_2",
    createdAt: new Date("2024-02-10"),
    updatedAt: new Date("2024-05-28"),
  },
  {
    id: "3",
    name: "Mia Wang",
    email: "miawang@example.com",
    primaryPlatform: "Instagram",
    followerCount: 320000,
    status: "active",
    data: { 城市: "广州", 内容方向: "时尚穿搭", 语言: "中英双语" },
    scrapedPosts: {},
    source: "paste",
    sourceRowId: null,
    createdAt: new Date("2024-03-05"),
    updatedAt: new Date("2024-06-02"),
  },
  {
    id: "4",
    name: "周旭",
    email: "zhouxu@example.com",
    primaryPlatform: "抖音",
    followerCount: 890000,
    status: "pending",
    data: { 城市: "成都", 内容方向: "美食探店" },
    scrapedPosts: {},
    source: "manual",
    sourceRowId: null,
    createdAt: new Date("2024-04-20"),
    updatedAt: new Date("2024-04-20"),
  },
  {
    id: "5",
    name: "Emma Liu",
    email: "emmaliu@example.com",
    primaryPlatform: "YouTube",
    followerCount: 45000,
    status: "archived",
    data: { 城市: "深圳", 内容方向: "健身运动", 语言: "英文" },
    scrapedPosts: {},
    source: "google_sheet",
    sourceRowId: "row_5",
    createdAt: new Date("2023-11-01"),
    updatedAt: new Date("2024-01-10"),
  },
];

const SEED_FORM_FIELDS: FormField[] = [
  { id: "f1", key: "城市", label: "城市", type: "text", isCore: false, sortOrder: 0, createdAt: new Date() },
  { id: "f2", key: "内容方向", label: "内容方向", type: "text", isCore: false, sortOrder: 1, createdAt: new Date() },
  { id: "f3", key: "合作意向", label: "合作意向", type: "text", isCore: false, sortOrder: 2, createdAt: new Date() },
  { id: "f4", key: "微信", label: "微信", type: "text", isCore: false, sortOrder: 3, createdAt: new Date() },
  { id: "f5", key: "语言", label: "语言", type: "text", isCore: false, sortOrder: 4, createdAt: new Date() },
];

// ── 数据访问函数 ────────────────────────────────────────────────────────────

export async function getCreators(): Promise<Creator[]> {
  if (!hasDatabaseUrl) return SEED_CREATORS;
  const { db, schema } = await import("@/lib/db");
  const rows = await db.select().from(schema.creators).orderBy(schema.creators.createdAt);
  // 列表页只需要 scrapedPosts 的“每月条数”，不需要完整帖子正文。
  // 剥掉正文等大字段，大幅减小传给前端的数据量（避免开发模式内存暴涨）。
  return rows.map((c) => {
    const sp = (c.scrapedPosts ?? {}) as Record<string, unknown[]>;
    const slim: Record<string, unknown[]> = {};
    for (const [month, arr] of Object.entries(sp)) {
      // 保留数组长度即可（表格只读 .length），元素用空对象占位
      slim[month] = Array.isArray(arr) ? arr.map(() => ({})) : [];
    }
    return { ...c, scrapedPosts: slim } as Creator;
  });
}

export async function getCreatorById(id: string): Promise<Creator | null> {
  if (!hasDatabaseUrl) return SEED_CREATORS.find((c) => c.id === id) ?? null;
  const { db, schema } = await import("@/lib/db");
  const { eq } = await import("drizzle-orm");
  const rows = await db.select().from(schema.creators).where(eq(schema.creators.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function getFormFields(): Promise<FormField[]> {
  if (!hasDatabaseUrl) return SEED_FORM_FIELDS;
  const { db, schema } = await import("@/lib/db");
  return db.select().from(schema.formFields).orderBy(schema.formFields.sortOrder);
}

export async function getStats() {
  const creators = await getCreators();

  // 等级统计:从 status 里提取 L1/L2/L3/L4;× 和其他不计入有效总数
  const LEVELS = ["L1", "L2", "L3", "L4"] as const;
  const byLevel: Record<string, number> = { L1: 0, L2: 0, L3: 0, L4: 0 };
  let excluded = 0; // × 或无等级

  for (const c of creators) {
    const s = (c.status ?? "").trim();
    const level = LEVELS.find((l) => s.toUpperCase().startsWith(l));
    if (level) byLevel[level]++;
    else excluded++;
  }

  // 有效总数 = L1+L2+L3+L4(× 不算)
  const validTotal = byLevel.L1 + byLevel.L2 + byLevel.L3 + byLevel.L4;

  // 按平台分布(基于 primaryPlatform,可能多为空,作为辅助)
  const byPlatform: Record<string, number> = {};
  for (const c of creators) {
    if (c.primaryPlatform) byPlatform[c.primaryPlatform] = (byPlatform[c.primaryPlatform] ?? 0) + 1;
  }

  // 最近 5 条
  const recent = [...creators]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 5);

  return {
    total: creators.length, // 全部记录数(含 ×)
    validTotal, // 有效创作者(L1-L4)
    excluded, // × 或无等级
    byLevel,
    byPlatform,
    recent,
  };
}

export async function getSyncRuns(): Promise<SyncRun[]> {
  if (!hasDatabaseUrl) return [];
  const { db, schema } = await import("@/lib/db");
  const { desc } = await import("drizzle-orm");
  return db.select().from(schema.syncRuns).orderBy(desc(schema.syncRuns.startedAt)).limit(20);
}

export async function getChallengePosts(): Promise<ChallengePost[]> {
  if (!hasDatabaseUrl) return [];
  const { db, schema } = await import("@/lib/db");
  const { desc } = await import("drizzle-orm");
  return db.select().from(schema.challengePosts).orderBy(desc(schema.challengePosts.updatedAt));
}
