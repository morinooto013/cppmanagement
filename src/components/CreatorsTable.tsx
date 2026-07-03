"use client";

import { useMemo, useState, useCallback } from "react";
import {
  useReactTable,
  getCoreRowModel,
  getFilteredRowModel,
  flexRender,
  createColumnHelper,
  type ColumnFiltersState,
} from "@tanstack/react-table";
import type { Creator, FormField } from "@/lib/db/schema";
import { matchCoreField } from "@/lib/fields";

const helper = createColumnHelper<Creator>();

function extractUrl(val: unknown): string | null {
  if (!val) return null;
  const m = String(val).match(/https?:\/\/[^\s,，；]+/i);
  return m ? m[0] : null;
}

function UrlCell({ value }: { value: unknown }) {
  const url = extractUrl(value);
  const display = String(value ?? "");
  if (!display || display === "null") return <span className="text-gray-300">—</span>;
  if (url) {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer"
        className="text-indigo-600 hover:underline max-w-[280px] truncate block" title={url}>
        {url}
      </a>
    );
  }
  return <span className="text-gray-700 max-w-[280px] truncate block" title={display}>{display}</span>;
}

/** 投稿列单元格：显示「N 条」，点详情看全部。空则显示 —。 */
/**
 * 投稿计数单元格：显示「已填表数 / 抓取数」。
 * filled = 创作者填表/同步进来的链接数；scraped = 关键词抓取到的帖子数。
 * 仅当「完全没填表但有抓取」（如 0/3）时标红——这类是漏填的重点。
 */
function PostCountCell({ filled, scraped }: { filled: number; scraped: number }) {
  if (filled === 0 && scraped === 0) return <span className="text-gray-300">—</span>;
  const missing = filled === 0 && scraped > 0;
  return (
    <span className={missing ? "text-red-600 font-medium" : "text-gray-700"}
      title={missing ? `没填表，但抓到 ${scraped} 条` : `填表 ${filled} 条`}>
      {filled}<span className="text-gray-400">/</span>{scraped}
    </span>
  );
}

/** 判断一个动态字段 key 是否是「N月投稿」格式 */
function isPostColumn(key: string): boolean {
  return /^\d+月投稿$/.test(key);
}

/** 「4月投稿」→「4月」，用于对应 scrapedPosts 的键 */
function postColumnToMonth(key: string): string {
  return key.replace(/投稿$/, "");
}

/** 统计某创作者某月抓取到的帖子数 */
function scrapedCountForMonth(row: Creator, postColumnKey: string): number {
  const month = postColumnToMonth(postColumnKey);
  const sp = (row.scrapedPosts ?? {}) as Record<string, unknown[]>;
  return Array.isArray(sp[month]) ? sp[month].length : 0;
}

/** 编辑模式下的输入框：整行统一进入/退出编辑态 */
function EditInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <input
      value={value}
      onChange={e => onChange(e.target.value)}
      className="w-full min-w-[80px] px-1 py-0.5 border border-indigo-300 rounded text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500 bg-indigo-50"
    />
  );
}

/** 一键复制当前筛选结果里的所有邮箱（每行一个） */
function CopyEmailsButton({ rows }: { rows: Creator[] }) {
  const [copied, setCopied] = useState(false);
  function copy() {
    const emails = rows.map(r => r.email ?? "").filter(Boolean).join("\n");
    navigator.clipboard.writeText(emails).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }
  return (
    <button onClick={copy}
      className="px-3 py-1.5 rounded-md border border-gray-300 text-sm hover:bg-gray-50 text-gray-600">
      {copied ? "已复制 ✓" : `复制邮箱 (${rows.filter(r => r.email).length})`}
    </button>
  );
}

// 社媒固定列（顺序）。投稿列（N月投稿）会动态追加在末尾，不写死月份。
const FIXED_DYNAMIC_KEYS = ["X", "YouTube", "TikTok", "Instagram", "其他社媒", "Discord账号", "国家"];
const URL_KEYS = new Set(["X", "YouTube", "TikTok", "Instagram", "其他社媒"]);
// 不参与编辑的列。留空：URL 社媒列也可编辑（编辑态显示输入框，非编辑态显示可点链接）。
const READONLY_KEYS = new Set<string>();

// 等级下拉选项（编辑时用）
const STATUS_OPTIONS = ["L1 Pioneer", "L2 Vanguard", "L3 Elite", "L4 Legend", "×", "pending"];

export default function CreatorsTable({ creators: initialCreators, fields }: {
  creators: Creator[]; fields: FormField[];
}) {
  const [creators, setCreators] = useState(initialCreators);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [globalFilter, setGlobalFilter] = useState("");
  // 投稿筛选：{ column: "4月投稿", mode: "has" | "empty" | "unfilled" } | null
  // has=有投稿(填表或抓取) / empty=都没有 / unfilled=没填表但有抓取(0/N)
  const [postFilter, setPostFilter] = useState<{ column: string; mode: "has" | "empty" | "unfilled" } | null>(null);

  // 编辑态：editingId = 正在编辑的 rowId；draft = 该行的草稿数据
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const startEdit = useCallback((rowId: string) => {
    const c = creators.find(r => r.id === rowId);
    if (!c) return;
    const d: Record<string, string> = {
      name: c.name ?? "",
      email: c.email ?? "",
      status: c.status ?? "",
      primaryPlatform: c.primaryPlatform ?? "",
      followerCount: c.followerCount != null ? String(c.followerCount) : "",
    };
    for (const key of FIXED_DYNAMIC_KEYS) {
      d[key] = String((c.data as Record<string, unknown>)?.[key] ?? "");
    }
    // 投稿列（N月投稿）也加载进 draft，支持手动编辑
    for (const key of Object.keys((c.data ?? {}) as Record<string, unknown>)) {
      if (isPostColumn(key)) d[key] = String((c.data as Record<string, unknown>)[key] ?? "");
    }
    setDraft(d);
    setEditingId(rowId);
  }, [creators]);

  const cancelEdit = useCallback(() => {
    setEditingId(null);
    setDraft({});
  }, []);

  const saveEdit = useCallback(async (rowId: string) => {
    setSaving(true);
    try {
      const c = creators.find(r => r.id === rowId);
      if (!c) return;
      // 分离 core 字段和动态字段
      const coreFields = ["name", "email", "status", "primaryPlatform", "followerCount"];
      const coreBody: Record<string, unknown> = {};
      for (const f of coreFields) {
        coreBody[f] = draft[f] || null;
      }
      // 动态字段合并进 data（保留未展示的原有字段）
      const existingData = (c.data ?? {}) as Record<string, unknown>;
      const newData = { ...existingData };
      for (const key of FIXED_DYNAMIC_KEYS) {
        if (!READONLY_KEYS.has(key)) newData[key] = draft[key] ?? "";
        else newData[key] = existingData[key]; // URL 列不修改
      }
      // 投稿列（N月投稿）：从 draft 写回，多条链接按行规整（去空行、trim）
      for (const key of Object.keys(draft)) {
        if (isPostColumn(key)) {
          const cleaned = draft[key].split("\n").map(s => s.trim()).filter(Boolean).join("\n");
          newData[key] = cleaned;
        }
      }
      await fetch(`/api/creators/${rowId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...coreBody, data: newData }),
      });
      setCreators(prev => prev.map(r => {
        if (r.id !== rowId) return r;
        return {
          ...r,
          name: (coreBody.name as string) ?? null,
          email: (coreBody.email as string) ?? null,
          status: (coreBody.status as string) ?? "pending",
          primaryPlatform: (coreBody.primaryPlatform as string) ?? null,
          data: newData,
        };
      }));
      setEditingId(null);
      setDraft({});
    } finally {
      setSaving(false);
    }
  }, [creators, draft]);

  // 删除某个创作者（永久删除，需二次确认）
  const handleDelete = useCallback(async (rowId: string) => {
    const c = creators.find(r => r.id === rowId);
    const label = c?.name || c?.email || "该创作者";
    if (!window.confirm(`确定要删除「${label}」吗？此操作不可撤销。`)) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/creators/${rowId}`, { method: "DELETE" });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? "删除失败");
      }
      setCreators(prev => prev.filter(r => r.id !== rowId));
      setEditingId(null);
      setDraft({});
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "删除失败");
    } finally {
      setSaving(false);
    }
  }, [creators]);

  const orderedDynamic = useMemo(() => {
    // 过滤掉能映射到核心字段的动态列（如「等级」→status，避免末尾重复列），以及空 key 的脏数据
    const dynamicFields = fields.filter(f => f.key && !f.isCore && !matchCoreField(f.key));
    const fieldMap = new Map(dynamicFields.map(f => [f.key, f]));
    const result: FormField[] = [];
    // 1. 固定社媒列按指定顺序
    for (const k of FIXED_DYNAMIC_KEYS) {
      const f = fieldMap.get(k);
      if (f) result.push(f);
    }
    // 2. 投稿列（N月投稿）按月份排序，追加
    const postFields = dynamicFields
      .filter(f => isPostColumn(f.key))
      .sort((a, b) => parseInt(a.key) - parseInt(b.key));
    result.push(...postFields);
    // 3. 其余未分类的动态列
    for (const f of dynamicFields) {
      if (!FIXED_DYNAMIC_KEYS.includes(f.key) && !isPostColumn(f.key)) result.push(f);
    }
    return result;
  }, [fields]);

  const columns = useMemo(() => [
    // 编辑按钮列
    helper.display({
      id: "__actions",
      header: "",
      cell: info => {
        const rowId = info.row.original.id;
        if (editingId === rowId) {
          return (
            <div className="flex gap-1">
              <button onClick={() => saveEdit(rowId)} disabled={saving}
                className="px-2 py-0.5 rounded bg-indigo-600 text-white text-xs hover:bg-indigo-700 disabled:opacity-50">
                {saving ? "…" : "保存"}
              </button>
              <button onClick={cancelEdit}
                className="px-2 py-0.5 rounded border border-gray-300 text-xs hover:bg-gray-50">
                取消
              </button>
              <button onClick={() => handleDelete(rowId)} disabled={saving}
                className="px-2 py-0.5 rounded border border-red-300 text-xs text-red-600 hover:bg-red-50 disabled:opacity-50">
                删除
              </button>
            </div>
          );
        }
        return (
          <button onClick={() => startEdit(rowId)}
            className="px-2 py-0.5 rounded border border-gray-200 text-xs text-gray-500 hover:bg-gray-100 hover:text-gray-800">
            编辑
          </button>
        );
      },
    }),
    helper.accessor("name", {
      header: "ID",
      cell: info => {
        const rowId = info.row.original.id;
        if (editingId === rowId)
          return <EditInput value={draft.name ?? ""} onChange={v => setDraft(p => ({ ...p, name: v }))} />;
        const name = info.getValue();
        return (
          <a href={`/creators/${rowId}`}
            className="text-indigo-600 hover:underline max-w-[180px] truncate block font-medium"
            title="查看详情">
            {name || <span className="text-gray-300">—</span>}
          </a>
        );
      },
    }),
    helper.accessor("email", {
      header: "邮箱",
      cell: info => {
        const rowId = info.row.original.id;
        const val = info.getValue() ?? "";
        if (editingId === rowId)
          return <EditInput value={draft.email ?? ""} onChange={v => setDraft(p => ({ ...p, email: v }))} />;
        return (
          <span className="max-w-[220px] truncate block" title={String(val)}>
            {val || <span className="text-gray-300">—</span>}
          </span>
        );
      },
    }),
    helper.accessor("status", {
      header: "等级",
      enableColumnFilter: true,
      cell: info => {
        const rowId = info.row.original.id;
        if (editingId === rowId)
          return (
            <select
              value={draft.status ?? ""}
              onChange={e => setDraft(p => ({ ...p, status: e.target.value }))}
              className="w-full min-w-[110px] px-1 py-0.5 border border-indigo-300 rounded text-sm bg-indigo-50 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <option value="">（空）</option>
              {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
              {/* 若当前值不在预设里，仍保留可见 */}
              {draft.status && !STATUS_OPTIONS.includes(draft.status) && (
                <option value={draft.status}>{draft.status}</option>
              )}
            </select>
          );
        return <span>{info.getValue() ?? <span className="text-gray-300">—</span>}</span>;
      },
    }),
    ...orderedDynamic.map(f =>
      helper.accessor(row => (row.data as Record<string, unknown>)?.[f.key] ?? "", {
        id: f.key,
        header: f.key,
        cell: info => {
          const rowId = info.row.original.id;
          // 投稿列：编辑态用多行 textarea（每行一个链接），非编辑显示「N 条」
          if (isPostColumn(f.key)) {
            if (editingId === rowId) {
              return (
                <textarea
                  value={draft[f.key] ?? ""}
                  onChange={e => setDraft(p => ({ ...p, [f.key]: e.target.value }))}
                  rows={3}
                  placeholder="每行一个链接"
                  className="w-full min-w-[160px] px-1 py-0.5 border border-indigo-300 rounded text-xs bg-indigo-50 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              );
            }
            return (
              <PostCountCell
                filled={String(info.getValue() ?? "").split("\n").map(s => s.trim()).filter(Boolean).length}
                scraped={scrapedCountForMonth(info.row.original, f.key)}
              />
            );
          }
          if (editingId === rowId && !READONLY_KEYS.has(f.key))
            return <EditInput value={draft[f.key] ?? ""} onChange={v => setDraft(p => ({ ...p, [f.key]: v }))} />;
          if (URL_KEYS.has(f.key)) return <UrlCell value={info.getValue()} />;
          const v = String(info.getValue() ?? "");
          return <span className="max-w-[200px] truncate block" title={v}>{v || <span className="text-gray-300">—</span>}</span>;
        },
      })
    ),
    // 主平台、粉丝数列已隐藏（数据库列保留，仅不在界面展示）
  ], [orderedDynamic, editingId, draft, saving, saveEdit, cancelEdit, startEdit, handleDelete]);

  // 投稿列的所有月份（动态），用于筛选下拉
  const postColumns = useMemo(
    () => orderedDynamic.filter(f => isPostColumn(f.key)).map(f => f.key),
    [orderedDynamic]
  );

  // 先按投稿筛选，再传给 table。「有投稿」= 填表 或 抓取 任一有内容。
  const filteredData = useMemo(() => {
    if (!postFilter) return creators;
    return creators.filter(c => {
      const filled = String((c.data as Record<string, unknown>)?.[postFilter.column] ?? "").trim().length > 0;
      const scraped = scrapedCountForMonth(c, postFilter.column) > 0;
      if (postFilter.mode === "has") return filled || scraped;
      if (postFilter.mode === "empty") return !filled && !scraped;
      // unfilled：没填表但有抓取（0/N）
      return !filled && scraped;
    });
  }, [creators, postFilter]);

  const table = useReactTable({
    data: filteredData,
    columns,
    state: { columnFilters, globalFilter },
    onColumnFiltersChange: setColumnFilters,
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });

  const statusOptions = useMemo(() => {
    const s = new Set(creators.map(c => c.status).filter(Boolean));
    return Array.from(s).sort() as string[];
  }, [creators]);

  const statusFilter = (columnFilters.find(f => f.id === "status")?.value as string) ?? "";

  function setFilter(id: string, value: string) {
    setColumnFilters(prev => {
      const others = prev.filter(f => f.id !== id);
      return value ? [...others, { id, value }] : others;
    });
  }

  return (
    // 整个区域高度固定，表头+筛选栏冻结，tbody 内部滚动
    <div className="flex flex-col" style={{ height: "calc(100vh - 160px)" }}>
      {/* 冻结区：筛选栏 */}
      <div className="flex flex-wrap gap-2 pb-3 shrink-0">
        <input value={globalFilter} onChange={e => setGlobalFilter(e.target.value)}
          placeholder="全局搜索…"
          className="px-3 py-1.5 rounded-md border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 w-44" />
        <select value={statusFilter} onChange={e => setFilter("status", e.target.value)}
          className="px-3 py-1.5 rounded-md border border-gray-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
          <option value="">所有等级</option>
          {statusOptions.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        {/* 投稿筛选：两个独立下拉，月份 + 有/无 */}
        <select
          value={postFilter?.column ?? ""}
          onChange={e => {
            const col = e.target.value;
            if (!col) { setPostFilter(null); return; }
            setPostFilter({ column: col, mode: postFilter?.mode ?? "has" });
          }}
          className="px-3 py-1.5 rounded-md border border-gray-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
          <option value="">所有投稿</option>
          {postColumns.map(col => <option key={col} value={col}>{col}</option>)}
        </select>
        <select
          value={postFilter?.mode ?? "has"}
          disabled={!postFilter?.column}
          onChange={e => postFilter && setPostFilter({ ...postFilter, mode: e.target.value as "has" | "empty" | "unfilled" })}
          className="px-3 py-1.5 rounded-md border border-gray-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-40">
          <option value="has">有内容</option>
          <option value="empty">空</option>
          <option value="unfilled">未填表（有抓取）</option>
        </select>
        <CopyEmailsButton rows={table.getRowModel().rows.map(r => r.original)} />
        <span className="self-center text-xs text-gray-400">
          显示 {table.getRowModel().rows.length} / {creators.length} 条
          {editingId && " · 编辑中（保存或取消后可编辑其他行）"}
        </span>
      </div>

      {/* 表格区域：overflow-auto 让内容可滚动，表头通过 sticky top-0 冻结 */}
      <div className="flex-1 overflow-auto bg-white rounded-xl border border-gray-200 min-h-0">
        <table className="text-sm border-collapse" style={{ tableLayout: "fixed", minWidth: "max-content" }}>
          <colgroup>
            {/* 编辑  ID   邮箱  等级 */}
            <col style={{ width: 72 }} />
            <col style={{ width: 120 }} />
            <col style={{ width: 180 }} />
            <col style={{ width: 110 }} />
          </colgroup>
          <thead className="bg-gray-50 sticky top-0 z-20 border-b border-gray-200">
            {table.getHeaderGroups().map(hg => (
              <tr key={hg.id}>
                {hg.headers.map((h, i) => {
                  const sticky = i < 4;
                  // 累计 left：0, 72, 192, 372
                  const lefts = [0, 72, 192, 372];
                  return (
                    <th key={h.id}
                      className={`px-2 py-2 text-left font-medium text-gray-600 whitespace-nowrap border-b border-gray-200${sticky ? " sticky z-20 bg-gray-50 border-r border-gray-200" : ""}`}
                      style={sticky ? { left: lefts[i] } : undefined}>
                      {flexRender(h.column.columnDef.header, h.getContext())}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-gray-100">
            {table.getRowModel().rows.map(row => (
              <tr key={row.id}
                className={`hover:bg-gray-50 ${editingId === row.original.id ? "bg-indigo-50/40" : ""}`}>
                {row.getVisibleCells().map((cell, i) => {
                  const sticky = i < 4;
                  const lefts = [0, 72, 192, 372];
                  const bg = editingId === row.original.id ? "bg-indigo-50" : "bg-white";
                  return (
                    <td key={cell.id}
                      className={`px-2 py-2 whitespace-nowrap overflow-hidden text-ellipsis${sticky ? ` sticky z-10 ${bg} border-r border-gray-100` : ""}`}
                      style={sticky ? { left: lefts[i] } : undefined}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  );
                })}
              </tr>
            ))}
            {table.getRowModel().rows.length === 0 && (
              <tr>
                <td colSpan={columns.length} className="px-4 py-8 text-center text-gray-400">
                  没有匹配的创作者
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
