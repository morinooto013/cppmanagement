import { getSyncRuns } from "@/lib/data";
import { formatDate } from "@/lib/format";
import SyncButton from "@/components/SyncButton";

export default async function SyncPage() {
  const runs = await getSyncRuns();
  const configured = !!process.env.DATABASE_URL && !!process.env.GOOGLE_SHEET_ID;

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Google 表单同步</h1>
        <SyncButton disabled={!configured} />
      </div>

      {!configured && (
        <div className="rounded-md bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-800">
          尚未配置 Google 同步。需要在 .env.local 设置 DATABASE_URL、GOOGLE_SHEET_ID
          和服务账号凭据,并把目标表格共享给服务账号邮箱(只读)。配置步骤见 README。
        </div>
      )}

      <div className="rounded-md bg-blue-50 border border-blue-200 px-4 py-3 text-sm text-blue-800 space-y-1">
        <p className="font-medium">这个同步在做什么</p>
        <p>读取 Google 表单的「投稿记录」(时间戳 + 邮箱 + 投稿链接),按<strong>邮箱</strong>匹配大表里已有的创作者,把投稿链接按时间戳归到 <strong>4月投稿</strong> / <strong>5月投稿</strong> 字段(同一人多条链接换行汇总,重复自动去重)。</p>
        <p className="text-blue-600">匹配不到邮箱的投稿会被跳过(说明该创作者还没在大表里),同步结果会显示有多少未匹配。</p>
      </div>

      <section>
        <h2 className="text-base font-medium mb-3">同步记录</h2>
        {runs.length === 0 ? (
          <p className="text-sm text-gray-400">暂无同步记录。</p>
        ) : (
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200 text-gray-600">
                <tr>
                  <th className="px-4 py-2 text-left font-medium">时间</th>
                  <th className="px-4 py-2 text-left font-medium">状态</th>
                  <th className="px-4 py-2 text-right font-medium">读取</th>
                  <th className="px-4 py-2 text-right font-medium">新增</th>
                  <th className="px-4 py-2 text-right font-medium">更新</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2">{formatDate(r.startedAt)}</td>
                    <td className="px-4 py-2">
                      <span
                        className={
                          r.status === "success"
                            ? "text-green-600"
                            : r.status === "error"
                            ? "text-red-600"
                            : "text-gray-500"
                        }
                      >
                        {r.status}
                      </span>
                      {r.error && <span className="text-xs text-red-400 ml-2">{r.error}</span>}
                    </td>
                    <td className="px-4 py-2 text-right">{r.rowsSeen}</td>
                    <td className="px-4 py-2 text-right">{r.rowsAdded}</td>
                    <td className="px-4 py-2 text-right">{r.rowsUpdated}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
