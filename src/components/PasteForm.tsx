"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CORE_FIELDS } from "@/lib/fields";

interface EditableField {
  label: string;
  value: string;
  coreKey: string | null;
  confidence: number;
}

const CORE_OPTIONS = [
  { value: "", label: "动态字段" },
  ...Object.entries(CORE_FIELDS).map(([key, def]) => ({ value: key, label: def.label })),
];

const PLACEHOLDER = `把创作者信息整段粘贴进来，例如：

ID：銀ペガ
邮箱：example@gmail.com
等级：L2 Vanguard
X：https://x.com/si1verPEGA
YouTube：https://www.youtube.com/@xxx
TikTok：
Instagram：
其他社媒：
Discord账号：silverpega
国家：🇯🇵日本`;

export default function PasteForm() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [fields, setFields] = useState<EditableField[] | null>(null);
  const [provider, setProvider] = useState("");
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedMsg, setSavedMsg] = useState("");
  // 查重命中的已有创作者
  const [dupMatches, setDupMatches] = useState<
    { id: string; name: string | null; email: string | null; matchedOn: string[] }[]
  >([]);

  async function handleParse() {
    setError("");
    setSavedMsg("");
    setDupMatches([]);
    setParsing(true);
    try {
      const res = await fetch("/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "解析失败");
      setFields(json.fields);
      setProvider(json.provider);
    } catch (e) {
      setError(e instanceof Error ? e.message : "解析失败");
    } finally {
      setParsing(false);
    }
  }

  function updateField(i: number, patch: Partial<EditableField>) {
    setFields((prev) => prev?.map((f, idx) => (idx === i ? { ...f, ...patch } : f)) ?? prev);
  }

  function removeField(i: number) {
    setFields((prev) => prev?.filter((_, idx) => idx !== i) ?? prev);
  }

  function addField() {
    setFields((prev) => [...(prev ?? []), { label: "", value: "", coreKey: null, confidence: 1 }]);
  }

  function payloadFields() {
    return (fields ?? [])
      .filter((f) => f.label.trim() && f.value.trim())
      .map((f) => ({ label: f.label, value: f.value, coreKey: f.coreKey || null }));
  }

  // 点「确认添加」：先查重。有重复则弹提示让用户选；无重复直接新增。
  async function handleSave() {
    if (!fields) return;
    setError("");
    setSaving(true);
    try {
      const chk = await fetch("/api/creators/check-duplicate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fields: payloadFields() }),
      });
      const chkJson = await chk.json();
      if (chk.ok && chkJson.matches?.length > 0) {
        setDupMatches(chkJson.matches);
        setSaving(false);
        return; // 停下，等用户选择
      }
      await doSave({}); // 无重复，直接新增
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
      setSaving(false);
    }
  }

  // 实际保存。opts.updateId=更新指定人；opts.forceNew=强制新增
  async function doSave(opts: { updateId?: string; forceNew?: boolean }) {
    if (!fields) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/creators", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fields: payloadFields(),
          source: "paste",
          ...(opts.updateId ? { mode: "update", updateId: opts.updateId } : {}),
          ...(opts.forceNew ? { mode: "new" } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "保存失败");
      const savedName = json.name || fields.find((f) => f.coreKey === "name")?.value || "该创作者";
      setSavedMsg(json.updated ? `已更新「${savedName}」的资料` : `已添加「${savedName}」到大表`);
      setFields(null);
      setText("");
      setDupMatches([]);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={12}
          placeholder={PLACEHOLDER}
          className="w-full px-3 py-2 rounded-md border border-gray-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        <button
          onClick={handleParse}
          disabled={!text.trim() || parsing}
          className="px-4 py-2 rounded-md bg-indigo-600 text-white text-sm hover:bg-indigo-700 disabled:opacity-40"
        >
          {parsing ? "识别中…" : "智能识别"}
        </button>
      </div>

      {savedMsg && (
        <div className="rounded-md bg-green-50 border border-green-200 px-4 py-2 text-sm text-green-700 flex items-center justify-between">
          <span>{savedMsg}</span>
          <a href="/creators" className="underline">查看大表 →</a>
        </div>
      )}

      {/* 查重命中：让用户选择更新哪个人 / 仍新增 / 取消 */}
      {dupMatches.length > 0 && (
        <div className="rounded-md bg-amber-50 border border-amber-300 px-4 py-3 text-sm space-y-3">
          <p className="font-medium text-amber-800">
            检测到可能重复：大表里有 {dupMatches.length} 位创作者和这次粘贴的信息有相同项
          </p>
          <div className="space-y-2">
            {dupMatches.map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-3 bg-white rounded-md border border-amber-200 px-3 py-2">
                <div className="min-w-0">
                  <span className="font-medium">{m.name || "(未命名)"}</span>
                  {m.email && <span className="text-gray-400 ml-2 text-xs">{m.email}</span>}
                  <span className="text-xs text-amber-600 ml-2">
                    相同项：{m.matchedOn.join("、")}
                  </span>
                </div>
                <button
                  onClick={() => doSave({ updateId: m.id })}
                  disabled={saving}
                  className="shrink-0 px-3 py-1 rounded bg-gray-900 text-white text-xs hover:bg-gray-700 disabled:opacity-50"
                >
                  更新这个人
                </button>
              </div>
            ))}
          </div>
          <div className="flex gap-2 pt-1">
            <button
              onClick={() => doSave({ forceNew: true })}
              disabled={saving}
              className="px-3 py-1.5 rounded-md border border-gray-300 text-sm hover:bg-white disabled:opacity-50"
            >
              仍作为新创作者添加
            </button>
            <button
              onClick={() => setDupMatches([])}
              disabled={saving}
              className="px-3 py-1.5 rounded-md text-sm text-gray-500 hover:text-gray-800 disabled:opacity-50"
            >
              取消
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-md bg-red-50 border border-red-200 px-4 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      {fields && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-medium">识别结果(确认后保存到大表)</h2>
            <span className="text-xs text-gray-400">来源:{provider}</span>
          </div>

          <div className="space-y-2">
            {fields.map((f, i) => (
              <div key={i} className="flex items-start gap-2">
                <select
                  value={f.coreKey ?? ""}
                  onChange={(e) => updateField(i, { coreKey: e.target.value || null })}
                  className="w-28 shrink-0 px-2 py-2 rounded-md border border-gray-300 text-sm bg-white"
                >
                  {CORE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <input
                  value={f.label}
                  onChange={(e) => updateField(i, { label: e.target.value })}
                  placeholder="字段名"
                  className="w-40 shrink-0 px-2 py-2 rounded-md border border-gray-300 text-sm"
                />
                <input
                  value={f.value}
                  onChange={(e) => updateField(i, { value: e.target.value })}
                  placeholder="值"
                  className="flex-1 px-2 py-2 rounded-md border border-gray-300 text-sm"
                />
                {f.confidence < 0.7 && (
                  <span className="self-center text-xs text-amber-500" title="置信度较低,请核对">
                    !
                  </span>
                )}
                <button
                  onClick={() => removeField(i)}
                  className="self-center text-gray-400 hover:text-red-500 px-1"
                  title="删除"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>

          <button onClick={addField} className="text-sm text-indigo-600 hover:underline">
            + 添加字段
          </button>

          <div className="pt-2">
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-2 rounded-md bg-gray-900 text-white text-sm hover:bg-gray-700 disabled:opacity-40"
            >
              {saving ? "保存中…" : "确认添加到大表"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
