"use client";

import { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import type { ChallengePost, PostMetric } from "@/lib/db/schema";

function firstUrl(s: string): string | null {
  const m = s.match(/https?:\/\/[^\s,，；]+/i);
  return m ? m[0] : null;
}

function fmtNum(n: number): string {
  if (n >= 10000) return `${(n / 10000).toFixed(1)}万`;
  return n.toLocaleString("zh-CN");
}

function fmtDate(iso: string): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" });
}

/** 汇总某人所有投稿的总曝光/总点赞（基于已抓取的 metrics）。 */
function sumMetrics(metrics: Record<string, PostMetric>): { views: number; likes: number; count: number } {
  let views = 0, likes = 0, count = 0;
  for (const m of Object.values(metrics ?? {})) {
    views += m.viewCount ?? 0;
    likes += m.likeCount ?? 0;
    count++;
  }
  return { views, likes, count };
}

/** 展开显示某人按月分组的投稿链接 + 每条的指标 */
function PostsDetail({ postsByMonth, metrics }: { postsByMonth: Record<string, string>; metrics: Record<string, PostMetric> }) {
  const months = Object.entries(postsByMonth)
    .filter(([, v]) => String(v ?? "").trim())
    .sort((a, b) => parseInt(a[0]) - parseInt(b[0]));
  if (months.length === 0) return <span className="text-gray-300">无投稿</span>;
  return (
    <div className="space-y-3">
      {months.map(([month, v]) => {
        const links = String(v).split("\n").map(s => s.trim()).filter(Boolean);
        return (
          <div key={month}>
            <p className="text-xs font-medium text-gray-500 mb-1">{month}（{links.length} 条）</p>
            <ol className="space-y-1.5">
              {links.map((link, i) => {
                const m = metrics?.[link];
                return (
                  <li key={i} className="flex items-start gap-2">
                    <span className="text-xs text-gray-400 mt-0.5 w-4 shrink-0">{i + 1}.</span>
                    <div className="min-w-0 flex-1">
                      <a href={firstUrl(link) ?? link} target="_blank" rel="noopener noreferrer"
                        className="text-sm text-indigo-600 hover:underline break-all">{link}</a>
                      {m ? (
                        <div className="text-xs text-gray-500 mt-0.5 flex flex-wrap gap-x-3">
                          <span>发帖:{fmtDate(m.createdAt)}</span>
                          <span>曝光:<b className="text-gray-700">{fmtNum(m.viewCount)}</b></span>
                          <span>点赞:<b className="text-gray-700">{fmtNum(m.likeCount)}</b></span>
                          <span>转发:{m.retweetCount}</span>
                          <span>收藏:{m.bookmarkCount}</span>
                        </div>
                      ) : (
                        <div className="text-xs text-gray-300 mt-0.5">
                          {firstUrl(link)?.match(/x\.com|twitter\.com/) ? "未抓取（点上方抓取数据按钮）" : "非 X 链接，不统计"}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        );
      })}
    </div>
  );
}

export default function ChallengeTable({ posts: initialPosts }: { posts: ChallengePost[] }) {
  const router = useRouter();
  const [posts, setPosts] = useState(initialPosts);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [importing, setImporting] = useState<string | null>(null);
  const [monthFilter, setMonthFilter] = useState("");
  const [emailFilter, setEmailFilter] = useState("");
  const [fetching, setFetching] = useState(false);
  const [fetchMsg, setFetchMsg] = useState("");

  async function handleFetchMetrics() {
    setFetching(true);
    setFetchMsg("");
    try {
      const res = await fetch("/api/challenge/fetch-metrics", { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "抓取失败");
      setFetchMsg(`完成:${json.fetched} 条 X 投稿已更新（${json.people} 人）${json.nonX ? `，${json.nonX} 条非 X 链接跳过` : ""}`);
      router.refresh();
    } catch (e) {
      setFetchMsg(e instanceof Error ? e.message : "抓取失败");
    } finally {
      setFetching(false);
    }
  }

  // 所有出现过的月份（用于筛选下拉）
  const allMonths = useMemo(() => {
    const s = new Set<string>();
    for (const p of posts) {
      for (const [m, v] of Object.entries(p.postsByMonth ?? {})) {
        if (String(v ?? "").trim()) s.add(m);
      }
    }
    return [...s].sort((a, b) => parseInt(a) - parseInt(b));
  }, [posts]);

  const filtered = useMemo(() => {
    return posts.filter(p => {
      if (emailFilter && !(p.email ?? "").toLowerCase().includes(emailFilter.toLowerCase())) return false;
      if (monthFilter) {
        const v = (p.postsByMonth ?? {})[monthFilter];
        if (!String(v ?? "").trim()) return false;
      }
      return true;
    });
  }, [posts, emailFilter, monthFilter]);

  function countPosts(p: ChallengePost): number {
    return Object.values(p.postsByMonth ?? {})
      .reduce((sum, v) => sum + String(v ?? "").split("\n").filter(s => s.trim()).length, 0);
  }

  async function handleImport(id: string) {
    setImporting(id);
    try {
      const res = await fetch("/api/challenge/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId: id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "导入失败");
      setPosts(prev => prev.map(p => p.id === id ? { ...p, imported: true, importedCreatorId: json.id } : p));
      router.refresh();
    } catch (e) {
      alert(e instanceof Error ? e.message : "导入失败");
    } finally {
      setImporting(null);
    }
  }

  return (
    <div className="space-y-3">
      {/* 筛选 */}
      <div className="flex flex-wrap gap-2 items-center">
        <input value={emailFilter} onChange={e => setEmailFilter(e.target.value)}
          placeholder="筛选邮箱…"
          className="px-3 py-1.5 rounded-md border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 w-52" />
        <select value={monthFilter} onChange={e => setMonthFilter(e.target.value)}
          className="px-3 py-1.5 rounded-md border border-gray-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
          <option value="">所有月份</option>
          {allMonths.map(m => <option key={m} value={m}>{m}</option>)}
        </select>
        <button onClick={handleFetchMetrics} disabled={fetching}
          className="px-4 py-1.5 rounded-md bg-indigo-600 text-white text-sm hover:bg-indigo-700 disabled:opacity-50">
          {fetching ? "抓取中…" : "抓取数据"}
        </button>
        <span className="self-center text-xs text-gray-400">显示 {filtered.length} / {posts.length} 人</span>
        {fetchMsg && <span className="text-xs text-gray-500">{fetchMsg}</span>}
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 border-b border-gray-200 text-gray-600">
            <tr>
              <th className="px-4 py-2.5 text-left font-medium">邮箱</th>
              <th className="px-4 py-2.5 text-left font-medium">投稿数</th>
              <th className="px-4 py-2.5 text-left font-medium">月份</th>
              <th className="px-4 py-2.5 text-right font-medium">总曝光</th>
              <th className="px-4 py-2.5 text-right font-medium">总点赞</th>
              <th className="px-4 py-2.5 text-left font-medium">状态</th>
              <th className="px-4 py-2.5 text-right font-medium">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {filtered.map(p => {
              const months = Object.entries(p.postsByMonth ?? {})
                .filter(([, v]) => String(v ?? "").trim())
                .map(([m]) => m).sort((a, b) => parseInt(a) - parseInt(b));
              const isOpen = expanded === p.id;
              const sums = sumMetrics((p.metrics ?? {}) as Record<string, PostMetric>);
              return (
                <>
                  <tr key={p.id} className="hover:bg-gray-50">
                    <td className="px-4 py-2.5">{p.email}</td>
                    <td className="px-4 py-2.5">{countPosts(p)} 条</td>
                    <td className="px-4 py-2.5 text-gray-500">{months.join("、")}</td>
                    <td className="px-4 py-2.5 text-right">
                      {sums.count > 0 ? <b>{fmtNum(sums.views)}</b> : <span className="text-gray-300">—</span>}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {sums.count > 0 ? fmtNum(sums.likes) : <span className="text-gray-300">—</span>}
                    </td>
                    <td className="px-4 py-2.5">
                      {p.imported
                        ? <span className="text-xs px-2 py-0.5 rounded-full bg-green-100 text-green-700">已转正</span>
                        : <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-500">新人</span>}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <button onClick={() => setExpanded(isOpen ? null : p.id)}
                        className="px-2 py-1 text-xs text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded">
                        {isOpen ? "收起" : "查看投稿"}
                      </button>
                      {!p.imported && (
                        <button onClick={() => handleImport(p.id)} disabled={importing === p.id}
                          className="ml-1 px-2 py-1 text-xs rounded bg-gray-900 text-white hover:bg-gray-700 disabled:opacity-50">
                          {importing === p.id ? "导入中…" : "导入大表"}
                        </button>
                      )}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr key={p.id + "-detail"}>
                      <td colSpan={7} className="px-4 py-3 bg-gray-50/50">
                        <PostsDetail
                          postsByMonth={(p.postsByMonth ?? {}) as Record<string, string>}
                          metrics={(p.metrics ?? {}) as Record<string, PostMetric>}
                        />
                      </td>
                    </tr>
                  )}
                </>
              );
            })}
            {filtered.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-gray-400">没有匹配的记录</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
