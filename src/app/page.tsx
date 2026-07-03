import { getStats } from "@/lib/data";
import LevelChart from "@/components/StatsCharts";

export default async function DashboardPage() {
  const stats = await getStats();

  const levelMeta: Record<string, { label: string; className: string }> = {
    L1: { label: "L1 Pioneer", className: "text-sky-600" },
    L2: { label: "L2 Vanguard", className: "text-indigo-600" },
    L3: { label: "L3 Elite", className: "text-violet-600" },
    L4: { label: "L4 Legend", className: "text-amber-600" },
  };

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-semibold">仪表盘</h1>

      {/* 有效总数 + 各等级 */}
      <div className="grid grid-cols-5 gap-4">
        <div className="bg-gray-900 text-white rounded-xl p-6">
          <p className="text-sm text-gray-300">有效创作者</p>
          <p className="text-3xl font-bold mt-1">{stats.validTotal}</p>
          <p className="text-xs text-gray-400 mt-1">L1–L4 合计</p>
        </div>
        {(["L1", "L2", "L3", "L4"] as const).map((lv) => (
          <div key={lv} className="bg-white rounded-xl border border-gray-200 p-6">
            <p className={`text-sm font-medium ${levelMeta[lv].className}`}>{levelMeta[lv].label}</p>
            <p className="text-3xl font-bold mt-1">{stats.byLevel[lv]}</p>
          </div>
        ))}
      </div>

      <p className="text-sm text-gray-500">
        全部记录 {stats.total} 条,其中 {stats.excluded} 条为 × 或无等级(不计入有效总数)。
      </p>

      {/* 等级分布图 */}
      <LevelChart
        byLevel={(["L1", "L2", "L3", "L4"] as const).map((lv) => ({
          name: levelMeta[lv].label,
          value: stats.byLevel[lv],
        }))}
      />

      {/* 最近新增 */}
      <section>
        <h2 className="text-base font-medium mb-3">最近新增</h2>
        <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
          {stats.recent.map((c) => (
            <div key={c.id} className="flex items-center justify-between px-5 py-3">
              <p className="font-medium">{c.name ?? "-"}</p>
              <span className="text-sm text-gray-500">{c.status ?? "-"}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
