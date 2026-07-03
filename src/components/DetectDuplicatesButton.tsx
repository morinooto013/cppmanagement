"use client";

import { useState } from "react";

type Group = {
  matchedOn: string[];
  members: { id: string; name: string | null; email: string | null }[];
};

/** 检测大表内部的重复创作者（邮箱/链接/Discord/ID 任一相同即分为一组）。 */
export default function DetectDuplicatesButton() {
  const [loading, setLoading] = useState(false);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [error, setError] = useState("");

  async function handleDetect() {
    setLoading(true);
    setError("");
    setGroups(null);
    try {
      const res = await fetch("/api/creators/find-duplicates", { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "检测失败");
      setGroups(json.groups);
    } catch (e) {
      setError(e instanceof Error ? e.message : "检测失败");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button
        onClick={handleDetect}
        disabled={loading}
        className="px-4 py-2 rounded-md border border-gray-300 text-sm hover:bg-gray-50 disabled:opacity-50"
      >
        {loading ? "检测中…" : "检测重复"}
      </button>

      {/* 结果弹层 */}
      {(groups !== null || error) && (
        <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center p-4" onClick={() => { setGroups(null); setError(""); }}>
          <div className="bg-white rounded-xl max-w-2xl w-full max-h-[80vh] overflow-auto p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">重复检测结果</h2>
              <button onClick={() => { setGroups(null); setError(""); }} className="text-gray-400 hover:text-gray-800">✕</button>
            </div>

            {error && <p className="text-sm text-red-600">{error}</p>}

            {groups && groups.length === 0 && (
              <p className="text-sm text-green-700">没有检测到重复，大表很干净 ✓</p>
            )}

            {groups && groups.length > 0 && (
              <>
                <p className="text-sm text-gray-500">
                  发现 {groups.length} 组可能重复（邮箱/链接/Discord/ID 任一相同）。点姓名可打开详情核对。
                </p>
                <div className="space-y-3">
                  {groups.map((g, i) => (
                    <div key={i} className="border border-amber-200 bg-amber-50 rounded-md px-3 py-2">
                      <p className="text-xs text-amber-700 mb-1.5">
                        相同项：{g.matchedOn.join("、")} · 共 {g.members.length} 人
                      </p>
                      <div className="space-y-1">
                        {g.members.map((m) => (
                          <div key={m.id} className="flex items-center gap-2 text-sm bg-white rounded px-2 py-1">
                            <a href={`/creators/${m.id}`} target="_blank" rel="noopener noreferrer"
                              className="font-medium text-indigo-600 hover:underline">
                              {m.name || "(未命名)"}
                            </a>
                            {m.email && <span className="text-xs text-gray-400 truncate">{m.email}</span>}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
