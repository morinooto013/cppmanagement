/** 把粉丝数格式化成易读形式:12800 → "1.28万"。 */
export function formatFollowers(n: number | null | undefined): string {
  if (n == null) return "-";
  if (n >= 10_000) {
    const wan = n / 10_000;
    return `${wan % 1 === 0 ? wan : wan.toFixed(1)}万`;
  }
  return n.toLocaleString("zh-CN");
}

/** 状态 → 中文标签 + 配色。 */
export const STATUS_META: Record<string, { label: string; className: string }> = {
  active: { label: "合作中", className: "bg-green-100 text-green-700" },
  pending: { label: "待跟进", className: "bg-amber-100 text-amber-700" },
  archived: { label: "已归档", className: "bg-gray-100 text-gray-500" },
};

export function statusMeta(status: string) {
  return STATUS_META[status] ?? { label: status, className: "bg-gray-100 text-gray-600" };
}

export function formatDate(d: Date | string): string {
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleDateString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" });
}
