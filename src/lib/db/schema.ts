import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  jsonb,
  timestamp,
} from "drizzle-orm/pg-core";

/**
 * 创作者主表。
 * 核心字段独立成列(便于统计/索引),其余动态表单字段全部进 `data` jsonb,
 * 这样 Google 表单新增问题时无需修改表结构。
 */
export const creators = pgTable("creators", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name"),
  email: text("email"),
  primaryPlatform: text("primary_platform"),
  followerCount: integer("follower_count"),
  status: text("status").default("pending").notNull(),
  // 动态字段:键 = 表单问题(对应 form_fields.key),值 = 回答
  data: jsonb("data").$type<Record<string, unknown>>().default({}).notNull(),
  // 抓取到的 X 帖子（关键词搜索得来，区别于创作者填表的投稿）
  // 按月份归类：{ "4月": [ScrapedPost, ...], "5月": [...] }
  scrapedPosts: jsonb("scraped_posts").$type<Record<string, ScrapedPost[]>>().default({}).notNull(),
  source: text("source").default("manual").notNull(), // google_sheet | paste | manual
  sourceRowId: text("source_row_id"), // Sheet 行/responseId 稳定标识,增量同步幂等键
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * 已知表单字段登记表。
 * 同步时发现新表头会自动登记,前端据此渲染动态列、做粘贴解析的目标字段对齐。
 */
export const formFields = pgTable("form_fields", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull().unique(), // data jsonb 里的键
  label: text("label").notNull(), // 展示名
  type: text("type").default("text").notNull(), // text | number | url | date | enum
  isCore: boolean("is_core").default(false).notNull(), // 是否提升为核心列
  sortOrder: integer("sort_order").default(0).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * 同步日志,便于排查每次从 Sheet 拉取的结果。
 */
export const syncRuns = pgTable("sync_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  rowsSeen: integer("rows_seen").default(0).notNull(),
  rowsAdded: integer("rows_added").default(0).notNull(),
  rowsUpdated: integer("rows_updated").default(0).notNull(),
  status: text("status").default("running").notNull(), // running | success | error
  error: text("error"),
});

/**
 * 新人任务投稿表(独立于创作者大表)。
 * 来源:Google 表单 D 列 = 「新規メンバー向けチャレンジ」的投稿。
 * 按邮箱聚合,只存月份/邮箱/投稿链接;可一键转正到创作者大表。
 */
export const challengePosts = pgTable("challenge_posts", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(), // 按邮箱聚合,一个邮箱一条
  // 按月份归类的投稿链接:{ "4月": "url\nurl", "5月": "url" }
  postsByMonth: jsonb("posts_by_month").$type<Record<string, string>>().default({}).notNull(),
  // 每条投稿链接的 X 数据指标:{ "https://x.com/.../status/123": { viewCount, likeCount, retweetCount, bookmarkCount, createdAt, fetchedAt } }
  metrics: jsonb("metrics").$type<Record<string, PostMetric>>().default({}).notNull(),
  imported: boolean("imported").default(false).notNull(), // 是否已转正进大表
  importedCreatorId: uuid("imported_creator_id"), // 转正后对应的创作者 id
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/** 单条投稿的 X 数据指标 */
export type PostMetric = {
  viewCount: number;
  likeCount: number;
  retweetCount: number;
  bookmarkCount: number;
  createdAt: string; // 发帖时间（ISO 字符串）
  fetchedAt: string; // 抓取时间（ISO 字符串）
};

/** 关键词搜索抓到的单条 X 帖子 */
export type ScrapedPost = {
  tweetId: string;
  url: string;
  text: string;
  viewCount: number;
  likeCount: number;
  createdAt: string; // 发帖时间（ISO）
  matchedKeywords: string[]; // 命中的关键词
  sentiment: "positive" | "negative" | "neutral" | null; // AI 情感（阶段三填，先 null）
  sentimentChecked: boolean; // 是否已人工复核
};

/**
 * 舆情监测：关键词搜索抓到、但没匹配上创作者大表的作者。
 * （要么没填 X 账号，要么不在大表里）按作者聚合、按月份归类帖子。
 */
export const monitoredAuthors = pgTable("monitored_authors", {
  id: uuid("id").primaryKey().defaultRandom(),
  handle: text("handle").notNull().unique(), // X 用户名（小写），聚合键
  displayName: text("display_name"), // X 昵称
  profileUrl: text("profile_url"),
  // 按月份归类的抓取帖子：{ "4月": [ScrapedPost, ...] }
  postsByMonth: jsonb("posts_by_month").$type<Record<string, ScrapedPost[]>>().default({}).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export type Creator = typeof creators.$inferSelect;
export type NewCreator = typeof creators.$inferInsert;
export type FormField = typeof formFields.$inferSelect;
export type SyncRun = typeof syncRuns.$inferSelect;
export type ChallengePost = typeof challengePosts.$inferSelect;
export type MonitoredAuthor = typeof monitoredAuthors.$inferSelect;
