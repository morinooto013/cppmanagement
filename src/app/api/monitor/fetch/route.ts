import { NextResponse } from "next/server";
import { fetchKeywordPosts } from "@/lib/monitor/fetchKeywordPosts";

// 抓取耗时（3 关键词翻页）
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function POST() {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ error: "尚未配置 DATABASE_URL" }, { status: 503 });
  }
  if (!process.env.TWITTERAPI_KEY) {
    return NextResponse.json({ error: "尚未配置 TWITTERAPI_KEY" }, { status: 503 });
  }
  try {
    const result = await fetchKeywordPosts();
    return NextResponse.json(result);
  } catch (e) {
    console.error("[monitor/fetch] 抓取失败", e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "抓取失败" },
      { status: 500 }
    );
  }
}
