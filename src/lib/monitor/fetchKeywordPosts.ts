import { db, schema } from "@/lib/db";
import { eq, sql } from "drizzle-orm";
import type { ScrapedPost } from "@/lib/db/schema";

const KEYWORDS = ["ViduCPP", "Vidu", "vidujapan"];
const SINCE = "2026-04-01";
const MAX_PAGES_PER_KEYWORD = 25; // 每个关键词最多翻页数，防额度失控

type RawTweet = {
  id: string;
  url: string;
  text: string;
  viewCount?: number;
  likeCount?: number;
  createdAt?: string;
  author?: { userName?: string; name?: string; url?: string };
};

/** 翻页拉取某关键词的全部帖子（since 2026-04-01）。 */
async function searchKeyword(keyword: string, key: string): Promise<RawTweet[]> {
  const all: RawTweet[] = [];
  let cursor = "";
  let pages = 0;
  while (pages < MAX_PAGES_PER_KEYWORD) {
    const q = encodeURIComponent(`${keyword} since:${SINCE}`);
    const url = `https://api.twitterapi.io/twitter/tweet/advanced_search?query=${q}&queryType=Latest${cursor ? `&cursor=${cursor}` : ""}`;
    const res = await fetch(url, { headers: { "x-api-key": key } });
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`twitterapi.io 搜索错误 ${res.status}: ${t.slice(0, 200)}`);
    }
    const j = await res.json();
    all.push(...(j.tweets ?? []));
    pages++;
    if (!j.has_next_page || !j.next_cursor) break;
    cursor = j.next_cursor;
  }
  return all;
}

/** 从发帖时间提取月份标签，如 "4月"。 */
function monthLabel(createdAt: string): string | null {
  const d = new Date(createdAt);
  if (isNaN(d.getTime())) return null;
  return `${d.getUTCMonth() + 1}月`;
}

/** 把原始推文转成 ScrapedPost，并记录命中的关键词。 */
function toScrapedPost(tw: RawTweet, keywords: string[]): ScrapedPost {
  return {
    tweetId: tw.id,
    url: tw.url,
    text: tw.text ?? "",
    viewCount: tw.viewCount ?? 0,
    likeCount: tw.likeCount ?? 0,
    createdAt: tw.createdAt ? new Date(tw.createdAt).toISOString() : "",
    matchedKeywords: keywords,
    sentiment: null,
    sentimentChecked: false,
  };
}

/**
 * 抓取关键词帖子 → 按作者 handle 匹配创作者大表：
 *  - 匹配上 → 写进 creator.scrapedPosts（按月份）
 *  - 没匹配上 → 写进 monitored_authors（按月份）
 * 全部按 tweetId 去重，幂等（重复抓取覆盖更新指标）。
 */
export async function fetchKeywordPosts() {
  const key = process.env.TWITTERAPI_KEY;
  if (!key) throw new Error("TWITTERAPI_KEY 未配置");

  // 1. 抓三个关键词，按 tweetId 去重并记录命中的关键词
  const tweetMap = new Map<string, { tw: RawTweet; keywords: Set<string> }>();
  for (const kw of KEYWORDS) {
    const tweets = await searchKeyword(kw, key);
    for (const tw of tweets) {
      if (!tw.id) continue;
      const existing = tweetMap.get(tw.id);
      if (existing) existing.keywords.add(kw);
      else tweetMap.set(tw.id, { tw, keywords: new Set([kw]) });
    }
  }

  // 2. 按作者 handle 聚合帖子
  const byAuthor = new Map<string, { name?: string; profileUrl?: string; posts: RawTweet[]; keywords: Map<string, Set<string>> }>();
  for (const { tw, keywords } of tweetMap.values()) {
    const handle = tw.author?.userName?.toLowerCase();
    if (!handle) continue;
    if (!byAuthor.has(handle)) {
      byAuthor.set(handle, { name: tw.author?.name, profileUrl: tw.author?.url, posts: [], keywords: new Map() });
    }
    const rec = byAuthor.get(handle)!;
    rec.posts.push(tw);
    rec.keywords.set(tw.id, keywords);
  }

  // 3. 取大表所有创作者的 X handle → creatorId
  const creators = await db.select({ id: schema.creators.id, data: schema.creators.data, scrapedPosts: schema.creators.scrapedPosts }).from(schema.creators);
  const handleToCreator = new Map<string, { id: string; scrapedPosts: Record<string, ScrapedPost[]> }>();
  for (const c of creators) {
    const x = String((c.data as Record<string, unknown>)?.X ?? "");
    const m = x.match(/x\.com\/([A-Za-z0-9_]+)/i);
    if (m) handleToCreator.set(m[1].toLowerCase(), { id: c.id, scrapedPosts: (c.scrapedPosts ?? {}) as Record<string, ScrapedPost[]> });
  }

  let matchedAuthors = 0, skippedAuthors = 0, totalPosts = 0;

  // 4. 只处理匹配上大表的作者；没匹配上的暂时跳过（监测板块后续再做）
  for (const [handle, rec] of byAuthor) {
    const matched = handleToCreator.get(handle);
    if (!matched) { skippedAuthors++; continue; }

    // 按月份归类 ScrapedPost
    const byMonth: Record<string, ScrapedPost[]> = {};
    for (const tw of rec.posts) {
      const ml = tw.createdAt ? monthLabel(tw.createdAt) : null;
      if (!ml) continue;
      const post = toScrapedPost(tw, [...(rec.keywords.get(tw.id) ?? [])]);
      (byMonth[ml] ??= []).push(post);
      totalPosts++;
    }

    // 合并进创作者（按 tweetId 去重，新数据覆盖，保留人工复核标记）
    const merged = mergeScrapedByMonth(matched.scrapedPosts, byMonth);
    await db.update(schema.creators).set({ scrapedPosts: merged, updatedAt: new Date() }).where(eq(schema.creators.id, matched.id));
    matchedAuthors++;
  }

  return { ok: true, uniqueTweets: tweetMap.size, authors: byAuthor.size, matchedAuthors, skippedAuthors, totalPosts };
}

/** 合并两个「月份→帖子数组」，按 tweetId 去重（新覆盖旧，保留人工复核标记）。 */
function mergeScrapedByMonth(
  existing: Record<string, ScrapedPost[]>,
  incoming: Record<string, ScrapedPost[]>
): Record<string, ScrapedPost[]> {
  const result: Record<string, ScrapedPost[]> = {};
  const allMonths = new Set([...Object.keys(existing ?? {}), ...Object.keys(incoming ?? {})]);
  for (const month of allMonths) {
    const byId = new Map<string, ScrapedPost>();
    for (const p of existing?.[month] ?? []) byId.set(p.tweetId, p);
    for (const p of incoming?.[month] ?? []) {
      const old = byId.get(p.tweetId);
      // 保留已有的人工复核结果
      if (old?.sentimentChecked) byId.set(p.tweetId, { ...p, sentiment: old.sentiment, sentimentChecked: true });
      else byId.set(p.tweetId, p);
    }
    result[month] = [...byId.values()].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }
  return result;
}
