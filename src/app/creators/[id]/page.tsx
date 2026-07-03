import { getCreatorById } from "@/lib/data";
import { statusMeta, formatDate } from "@/lib/format";
import { CORE_FIELDS } from "@/lib/fields";
import type { ScrapedPost } from "@/lib/db/schema";
import Link from "next/link";
import { notFound } from "next/navigation";

// 社媒列（值是单条链接）
const SOCIAL_KEYS = ["X", "YouTube", "TikTok", "Instagram", "其他社媒"];
// 判断是否「N月投稿」列
function isPostKey(key: string): boolean {
  return /^\d+月投稿$/.test(key);
}
// 从字符串提取首个 URL
function firstUrl(s: string): string | null {
  const m = s.match(/https?:\/\/[^\s,，；]+/i);
  return m ? m[0] : null;
}
// 「4月投稿」→「4月」
function postKeyToMonth(key: string): string {
  return key.replace(/投稿$/, "");
}

export default async function CreatorDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const creator = await getCreatorById(id);
  if (!creator) notFound();

  const sm = statusMeta(creator.status);
  const data = (creator.data as Record<string, unknown>) ?? {};
  const scraped = (creator.scrapedPosts as Record<string, ScrapedPost[]>) ?? {};

  // 社媒列、其他字段
  const socialEntries = Object.entries(data)
    .filter(([k, v]) => SOCIAL_KEYS.includes(k) && String(v ?? "").trim());
  const otherEntries = Object.entries(data)
    .filter(([k, v]) => !isPostKey(k) && !SOCIAL_KEYS.includes(k) && String(v ?? "").trim());

  // 按月合并「已填表」和「抓取到」。月份键统一用「4月」。
  const filledByMonth: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(data)) {
    if (!isPostKey(k)) continue;
    const links = String(v ?? "").split("\n").map(s => s.trim()).filter(Boolean);
    if (links.length) filledByMonth[postKeyToMonth(k)] = links;
  }
  // 抓取到的：排除掉「已填表」里已有的链接（避免重复），只显示额外发现的
  const allMonths = [...new Set([...Object.keys(filledByMonth), ...Object.keys(scraped)])]
    .sort((a, b) => parseInt(a) - parseInt(b));
  const monthGroups = allMonths.map(month => {
    const filled = filledByMonth[month] ?? [];
    const filledUrls = new Set(filled.map(u => u.replace(/\?.*$/, "")));
    const scrapedPosts = (scraped[month] ?? []).filter(
      p => !filledUrls.has(p.url.replace(/\?.*$/, ""))
    );
    return { month, filled, scrapedPosts };
  }).filter(g => g.filled.length > 0 || g.scrapedPosts.length > 0);

  const coreRows = [
    { label: CORE_FIELDS.email.label, value: creator.email ?? "-" },
    // 主平台、粉丝数已隐藏（数据库列保留）
  ];

  return (
    <div className="space-y-6 max-w-3xl">
      <Link href="/creators" className="text-sm text-gray-500 hover:text-gray-900">
        ← 返回列表
      </Link>

      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">{creator.name ?? "(未命名)"}</h1>
          <p className="text-sm text-gray-500 mt-1">
            来源:{creator.source} · 创建于 {formatDate(creator.createdAt)}
          </p>
        </div>
        <span className={`text-sm px-3 py-1 rounded-full font-medium ${sm.className}`}>
          {sm.label}
        </span>
      </div>

      {/* 基本信息 */}
      <section className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
        {coreRows.map((r) => (
          <Row key={r.label} label={r.label} value={r.value} />
        ))}
      </section>

      {/* 社媒账号 */}
      {socialEntries.length > 0 && (
        <section>
          <h2 className="text-base font-medium mb-3">社媒账号</h2>
          <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
            {socialEntries.map(([k, v]) => (
              <LinkRow key={k} label={k} value={String(v)} />
            ))}
          </div>
        </section>
      )}

      {/* 投稿记录（按月分组：已填表 + 抓取到） */}
      {monthGroups.length > 0 && (
        <section>
          <h2 className="text-base font-medium mb-3">投稿记录</h2>
          <div className="space-y-4">
            {monthGroups.map(({ month, filled, scrapedPosts }) => (
              <div key={month} className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                <div className="px-5 py-2.5 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
                  <span className="font-medium text-sm">{month}</span>
                  <span className="text-xs text-gray-500">
                    已填表 {filled.length} 条
                    {scrapedPosts.length > 0 && <span className="text-amber-600"> · 额外抓到 {scrapedPosts.length} 条</span>}
                  </span>
                </div>

                {/* 已填表 */}
                {filled.length > 0 && (
                  <div>
                    <p className="px-5 pt-2.5 text-xs font-medium text-gray-400">已填表</p>
                    <ol className="divide-y divide-gray-100">
                      {filled.map((link, i) => (
                        <li key={i} className="px-5 py-2.5 flex items-start gap-3">
                          <span className="text-xs text-gray-400 mt-0.5 w-5 shrink-0">{i + 1}.</span>
                          <a href={link} target="_blank" rel="noopener noreferrer"
                            className="text-sm text-indigo-600 hover:underline break-all">{link}</a>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}

                {/* 抓取到（未填表） */}
                {scrapedPosts.length > 0 && (
                  <div className="bg-amber-50/40">
                    <p className="px-5 pt-2.5 text-xs font-medium text-amber-600">抓取到（未填表）</p>
                    <ol className="divide-y divide-amber-100/50">
                      {scrapedPosts.map((p, i) => (
                        <li key={p.tweetId} className="px-5 py-2.5 flex items-start gap-3">
                          <span className="text-xs text-gray-400 mt-0.5 w-5 shrink-0">{i + 1}.</span>
                          <div className="min-w-0 flex-1">
                            <a href={p.url} target="_blank" rel="noopener noreferrer"
                              className="text-sm text-indigo-600 hover:underline break-all">{p.url}</a>
                            <p className="text-xs text-gray-500 mt-0.5 flex flex-wrap gap-x-3">
                              <span>{formatDate(p.createdAt)}</span>
                              <span>曝光 {p.viewCount}</span>
                              <span>点赞 {p.likeCount}</span>
                              {p.matchedKeywords.length > 0 && <span className="text-gray-400">#{p.matchedKeywords.join(" #")}</span>}
                            </p>
                            {p.text && <p className="text-xs text-gray-400 mt-0.5 line-clamp-2">{p.text}</p>}
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 其他字段 */}
      {otherEntries.length > 0 && (
        <section>
          <h2 className="text-base font-medium mb-3">其他字段</h2>
          <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
            {otherEntries.map(([k, v]) => (
              <Row key={k} label={k} value={String(v ?? "-")} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex px-5 py-3">
      <span className="w-32 shrink-0 text-sm text-gray-500">{label}</span>
      <span className="text-sm text-gray-900">{value}</span>
    </div>
  );
}

/** 值为链接时渲染可点击；否则纯文本。 */
function LinkRow({ label, value }: { label: string; value: string }) {
  const url = firstUrl(value);
  return (
    <div className="flex px-5 py-3">
      <span className="w-32 shrink-0 text-sm text-gray-500">{label}</span>
      {url ? (
        <a href={url} target="_blank" rel="noopener noreferrer"
          className="text-sm text-indigo-600 hover:underline break-all">
          {value}
        </a>
      ) : (
        <span className="text-sm text-gray-900 break-all">{value}</span>
      )}
    </div>
  );
}
