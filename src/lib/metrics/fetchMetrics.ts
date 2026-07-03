import { db, schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import type { PostMetric } from "@/lib/db/schema";

/** 从 X/Twitter 链接提取推文 ID。非 X 链接返回 null。 */
export function extractTweetId(url: string): string | null {
  const m = url.match(/(?:x\.com|twitter\.com)\/[^/]+\/status\/(\d+)/i);
  return m ? m[1] : null;
}

type TwResult = {
  id: string;
  viewCount?: number;
  likeCount?: number;
  retweetCount?: number;
  bookmarkCount?: number;
  createdAt?: string;
};

/** 批量调 twitterapi.io 取推文数据（每批最多 100 个 ID）。 */
async function fetchTweets(ids: string[]): Promise<Map<string, TwResult>> {
  const key = process.env.TWITTERAPI_KEY;
  if (!key) throw new Error("TWITTERAPI_KEY 未配置");

  const result = new Map<string, TwResult>();
  const BATCH = 50; // twitterapi.io 单次最多 50 个 tweet_ids
  for (let i = 0; i < ids.length; i += BATCH) {
    const batch = ids.slice(i, i + BATCH);
    const url = `https://api.twitterapi.io/twitter/tweets?tweet_ids=${batch.join(",")}`;
    const res = await fetch(url, { headers: { "x-api-key": key } });
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`twitterapi.io 错误 ${res.status}: ${t.slice(0, 200)}`);
    }
    const json = await res.json();
    for (const tw of json.tweets ?? []) {
      result.set(tw.id, tw);
    }
  }
  return result;
}

/**
 * 抓取所有新人任务里 X 投稿的当前数据，存进 challenge_posts.metrics。
 * 抓取那一刻的数值（不管帖子发布多久）。
 * 返回统计：处理的人数、X 链接数、成功抓到的数、非 X 跳过数。
 */
export async function fetchChallengeMetrics() {
  const posts = await db.select().from(schema.challengePosts);

  // 收集所有 X 投稿链接 → tweetId
  const linkToId = new Map<string, string>(); // url -> tweetId
  let nonX = 0;
  for (const p of posts) {
    const byMonth = (p.postsByMonth ?? {}) as Record<string, string>;
    for (const v of Object.values(byMonth)) {
      for (const link of String(v).split("\n").map(s => s.trim()).filter(Boolean)) {
        const id = extractTweetId(link);
        if (id) linkToId.set(link, id);
        else nonX++;
      }
    }
  }

  const uniqueIds = [...new Set(linkToId.values())];
  if (uniqueIds.length === 0) {
    return { ok: true, people: 0, xLinks: 0, fetched: 0, nonX };
  }

  const tweetData = await fetchTweets(uniqueIds);
  const now = new Date().toISOString();
  let fetched = 0;
  let peopleUpdated = 0;

  for (const p of posts) {
    const byMonth = (p.postsByMonth ?? {}) as Record<string, string>;
    const metrics = { ...((p.metrics ?? {}) as Record<string, PostMetric>) };
    let changed = false;

    for (const v of Object.values(byMonth)) {
      for (const link of String(v).split("\n").map(s => s.trim()).filter(Boolean)) {
        const id = extractTweetId(link);
        if (!id) continue;
        const tw = tweetData.get(id);
        if (!tw) continue;
        metrics[link] = {
          viewCount: tw.viewCount ?? 0,
          likeCount: tw.likeCount ?? 0,
          retweetCount: tw.retweetCount ?? 0,
          bookmarkCount: tw.bookmarkCount ?? 0,
          createdAt: tw.createdAt ? new Date(tw.createdAt).toISOString() : "",
          fetchedAt: now,
        };
        changed = true;
        fetched++;
      }
    }

    if (changed) {
      await db.update(schema.challengePosts)
        .set({ metrics, updatedAt: new Date() })
        .where(eq(schema.challengePosts.id, p.id));
      peopleUpdated++;
    }
  }

  return { ok: true, people: peopleUpdated, xLinks: linkToId.size, fetched, nonX };
}
