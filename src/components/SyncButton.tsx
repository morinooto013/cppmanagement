"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function SyncButton({ disabled }: { disabled?: boolean }) {
  const router = useRouter();
  const [syncing, setSyncing] = useState(false);
  const [msg, setMsg] = useState("");

  async function handleSync() {
    setSyncing(true);
    setMsg("");
    try {
      const res = await fetch("/api/sync", { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "同步失败");
      setMsg(`完成:读取 ${json.rowsSeen} 条投稿、月度更新 ${json.monthlyUpdated} 位创作者、新人任务 ${json.challengeUpserted} 人`);
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "同步失败");
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="flex items-center gap-3">
      {msg && <span className="text-sm text-gray-500">{msg}</span>}
      <button
        onClick={handleSync}
        disabled={disabled || syncing}
        className="px-4 py-2 rounded-md bg-gray-900 text-white text-sm hover:bg-gray-700 disabled:opacity-40"
      >
        {syncing ? "同步中…" : "立即同步"}
      </button>
    </div>
  );
}
