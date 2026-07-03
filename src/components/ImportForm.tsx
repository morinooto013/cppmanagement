"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Papa from "papaparse";
import { matchCoreField, CORE_FIELDS } from "@/lib/fields";

type Row = Record<string, string>;

function coreLabel(key: string | null): string {
  if (!key) return "动态字段";
  return CORE_FIELDS[key as keyof typeof CORE_FIELDS]?.label ?? key;
}

export default function ImportForm() {
  const router = useRouter();
  const [csvText, setCsvText] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ added: number; skipped: number } | null>(null);

  function parsePreview(text: string) {
    setError("");
    setResult(null);
    const { data, meta, errors } = Papa.parse<Row>(text, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim(),
    });
    if (errors.length && data.length === 0) {
      setError("解析失败:" + errors[0]?.message);
      setHeaders([]);
      setRows([]);
      return;
    }
    setHeaders((meta.fields ?? []).filter(Boolean));
    setRows(data);
  }

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? "");
      setCsvText(text);
      parsePreview(text);
    };
    reader.readAsText(file, "utf-8");
  }

  async function handleImport() {
    setImporting(true);
    setError("");
    try {
      const res = await fetch("/api/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csvText }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "导入失败");
      setResult({ added: json.added, skipped: json.skipped });
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "导入失败");
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* 输入区:文件或粘贴 */}
      <div className="space-y-3">
        <input type="file" accept=".csv,text/csv" onChange={handleFile} className="block text-sm" />
        <p className="text-xs text-gray-400">或直接把表格内容粘贴到下面(从 Excel 复制即可):</p>
        <textarea
          value={csvText}
          onChange={(e) => {
            setCsvText(e.target.value);
            parsePreview(e.target.value);
          }}
          rows={6}
          placeholder={"姓名,邮箱,主平台,粉丝数,内容方向\n林小雨,lxy@example.com,小红书,12.8万,美妆"}
          className="w-full px-3 py-2 rounded-md border border-gray-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </div>

      {error && (
        <div className="rounded-md bg-red-50 border border-red-200 px-4 py-2 text-sm text-red-700">{error}</div>
      )}

      {result && (
        <div className="rounded-md bg-green-50 border border-green-200 px-4 py-3 text-sm text-green-800">
          导入完成:成功 {result.added} 条{result.skipped > 0 && `,跳过 ${result.skipped} 条`}。
          <a href="/creators" className="ml-2 underline">查看创作者</a>
        </div>
      )}

      {/* 列映射预览 */}
      {headers.length > 0 && !result && (
        <div className="space-y-3">
          <h2 className="text-base font-medium">
            列映射预览(共 {rows.length} 行)
          </h2>
          <div className="flex flex-wrap gap-2">
            {headers.map((h) => {
              const core = matchCoreField(h);
              return (
                <span
                  key={h}
                  className={`text-xs px-2 py-1 rounded-md border ${
                    core
                      ? "bg-indigo-50 border-indigo-200 text-indigo-700"
                      : "bg-gray-50 border-gray-200 text-gray-600"
                  }`}
                >
                  {h} → {coreLabel(core)}
                </span>
              );
            })}
          </div>

          {/* 前 5 行数据预览 */}
          <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  {headers.map((h) => (
                    <th key={h} className="px-3 py-2 text-left font-medium text-gray-600 whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.slice(0, 5).map((r, i) => (
                  <tr key={i}>
                    {headers.map((h) => (
                      <td key={h} className="px-3 py-2 whitespace-nowrap">{r[h] ?? ""}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > 5 && <p className="text-xs text-gray-400">仅显示前 5 行,导入时处理全部 {rows.length} 行。</p>}

          <button
            onClick={handleImport}
            disabled={importing}
            className="px-4 py-2 rounded-md bg-gray-900 text-white text-sm hover:bg-gray-700 disabled:opacity-40"
          >
            {importing ? "导入中…" : `确认导入 ${rows.length} 条`}
          </button>
        </div>
      )}
    </div>
  );
}
