"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** 触发关键词抓取（搜 ViduCPP/Vidu/vidujapan，匹配大表创作者）。耗时较长。 */
export default function FetchKeywordButton() {
  const router = useRouter();
  const [fetching, setFetching] = useState(false);
  const [msg, setMsg] = useState("");

  async function handleFetch() {
    if (fetching) return;
    setFetching(true);
    setMsg("");
    try {
      const res = await fetch("/api/monitor/fetch", { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "抓取失败");
      setMsg(`完成:匹配 ${json.matchedAuthors} 人、共 ${json.totalPosts} 条帖子`);
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "抓取失败");
    } finally {
      setFetching(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      {msg && <span className="text-xs text-gray-500">{msg}</span>}
      <button
        onClick={handleFetch}
        disabled={fetching}
        title="搜索 ViduCPP / Vidu / vidujapan 关键词的帖子，匹配到大表创作者名下。耗时约几分钟。"
        className="px-4 py-2 rounded-md border border-gray-300 text-sm hover:bg-gray-50 disabled:opacity-50"
      >
        {fetching ? "抓取中…（约几分钟）" : "抓取关键词帖子"}
      </button>
    </div>
  );
}
