import { NextResponse } from "next/server";
import { fetchChallengeMetrics } from "@/lib/metrics/fetchMetrics";

// 抓取可能耗时（批量请求 X 数据）
export const maxDuration = 120;
export const dynamic = "force-dynamic";

export async function POST() {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ error: "尚未配置 DATABASE_URL" }, { status: 503 });
  }
  if (!process.env.TWITTERAPI_KEY) {
    return NextResponse.json({ error: "尚未配置 TWITTERAPI_KEY" }, { status: 503 });
  }
  try {
    const result = await fetchChallengeMetrics();
    return NextResponse.json(result);
  } catch (e) {
    console.error("[fetch-metrics] 抓取失败", e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "抓取失败" },
      { status: 500 }
    );
  }
}
