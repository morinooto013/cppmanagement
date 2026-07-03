import { NextRequest, NextResponse } from "next/server";
import { syncPostsFromSheet } from "@/lib/sync/syncFromSheet";

// 同步可能耗时,放宽超时(Vercel 上限取决于套餐)。
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/** Vercel Cron 用 GET 触发,前端按钮用 POST 触发。两者共用同一逻辑。 */
async function handle(req: NextRequest) {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json(
      { error: "尚未配置 DATABASE_URL,无法同步。" },
      { status: 503 }
    );
  }

  // 鉴权:若配置了 CRON_SECRET,则要求请求带上(Vercel Cron 会带 Authorization: Bearer)。
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = req.headers.get("authorization");
    const headerSecret = req.headers.get("x-cron-secret");
    const ok = auth === `Bearer ${secret}` || headerSecret === secret;
    if (!ok) {
      return NextResponse.json({ error: "未授权" }, { status: 401 });
    }
  }

  try {
    const result = await syncPostsFromSheet();
    return NextResponse.json(result);
  } catch (e) {
    console.error("[sync] 同步失败", e);
    const message = e instanceof Error ? e.message : "同步失败";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  return handle(req);
}

export async function POST(req: NextRequest) {
  return handle(req);
}
