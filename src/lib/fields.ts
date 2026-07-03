import type { FormField } from "@/lib/db/schema";

/**
 * 核心字段定义:这些会被提升为 creators 表的独立列。
 * aliases 用于把不同表头/粘贴文本里的叫法归一到核心字段。
 */
export const CORE_FIELDS = {
  name: {
    label: "姓名",
    aliases: ["name", "姓名", "昵称", "创作者", "creator", "full name", "称呼", "id", "ID"],
  },
  email: {
    label: "邮箱",
    aliases: ["email", "邮箱", "e-mail", "mail", "电子邮件", "联系邮箱"],
  },
  primaryPlatform: {
    label: "主平台",
    aliases: ["platform", "平台", "主平台", "channel", "渠道", "primary platform"],
  },
  followerCount: {
    label: "粉丝数",
    aliases: [
      "followers",
      "follower count",
      "粉丝",
      "粉丝数",
      "粉丝量",
      "fans",
      "subscribers",
      "订阅数",
    ],
  },
  status: {
    label: "状态",
    aliases: ["status", "状态", "合作状态", "等级", "level", "tier"],
  },
} as const;

export type CoreFieldKey = keyof typeof CORE_FIELDS;

/** 归一化键名:小写、去空白和标点,便于别名匹配。 */
export function normalizeKey(raw: string | null | undefined): string {
  if (raw == null) return "";
  return String(raw)
    .trim()
    .toLowerCase()
    .replace(/[\s_\-:：()（）]/g, "");
}

/**
 * 把一个表头/标签匹配到核心字段键;匹配不到返回 null(即归为动态字段)。
 */
export function matchCoreField(label: string | null | undefined): CoreFieldKey | null {
  const norm = normalizeKey(label);
  if (!norm) return null;
  for (const [key, def] of Object.entries(CORE_FIELDS) as [
    CoreFieldKey,
    (typeof CORE_FIELDS)[CoreFieldKey]
  ][]) {
    if (normalizeKey(def.label) === norm) return key;
    if (def.aliases.some((a) => normalizeKey(a) === norm)) return key;
  }
  return null;
}

/**
 * 解析粉丝数文本:支持 "1.2k" / "12万" / "3.4M" / "1,234" 等写法。
 * 解析失败返回 null。
 */
export function parseFollowerCount(raw: unknown): number | null {
  if (typeof raw === "number") return Math.round(raw);
  if (typeof raw !== "string") return null;
  const s = raw.trim().toLowerCase().replace(/,/g, "").replace(/，/g, "");
  if (!s) return null;

  const wan = s.match(/^([\d.]+)\s*(万|w)$/);
  if (wan) return Math.round(parseFloat(wan[1]) * 10_000);

  const m = s.match(/^([\d.]+)\s*([km])?$/);
  if (m) {
    const n = parseFloat(m[1]);
    if (Number.isNaN(n)) return null;
    const unit = m[2];
    if (unit === "k") return Math.round(n * 1_000);
    if (unit === "m") return Math.round(n * 1_000_000);
    return Math.round(n);
  }
  const digits = s.match(/\d+/g);
  if (digits) return parseInt(digits.join(""), 10);
  return null;
}

/**
 * 把一组「标签 → 值」拆成核心字段 + 动态字段(data)。
 * 同步和粘贴解析共用,保证落库口径一致。
 */
export function splitCoreAndData(
  entries: { label: string; value: unknown }[]
): {
  core: {
    name?: string;
    email?: string;
    primaryPlatform?: string;
    followerCount?: number;
    status?: string;
  };
  data: Record<string, unknown>;
} {
  const core: ReturnType<typeof splitCoreAndData>["core"] = {};
  const data: Record<string, unknown> = {};

  for (const { label, value } of entries) {
    if (value == null || value === "") continue;
    const coreKey = matchCoreField(label);
    if (coreKey === "followerCount") {
      const n = parseFollowerCount(value);
      if (n != null) core.followerCount = n;
      else data[label] = value;
    } else if (coreKey) {
      core[coreKey] = String(value).trim();
    } else {
      // 动态字段:用归一化键存,避免大小写/空格造成重复列
      data[label] = value;
    }
  }
  return { core, data };
}

/** 给定已知 form_fields,返回用于前端动态渲染的列(核心列在前)。 */
export function buildColumns(fields: FormField[]) {
  const core = Object.entries(CORE_FIELDS).map(([key, def]) => ({
    key,
    label: def.label,
    isCore: true,
  }));
  const dynamic = fields
    .filter((f) => !f.isCore)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((f) => ({ key: f.key, label: f.label, isCore: false }));
  return [...core, ...dynamic];
}
