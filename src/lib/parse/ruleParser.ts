import type { FormField } from "@/lib/db/schema";
import type { CreatorParser, ParsedCreator, ParsedField } from "./types";
import { matchCoreField, CORE_FIELDS } from "@/lib/fields";

const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const URL_RE = /https?:\/\/[^\s,;，；]+/i;

// 平台关键词用于识别主平台（粘贴录入用）
const PLATFORM_KEYWORDS: Record<string, string> = {
  小红书: "小红书", xhs: "小红书",
  抖音: "抖音", douyin: "抖音",
  tiktok: "TikTok",
  快手: "快手",
  bilibili: "B站", "b站": "B站",
  微博: "微博", weibo: "微博",
  instagram: "Instagram", ins: "Instagram",
  youtube: "YouTube", "油管": "YouTube",
  twitter: "Twitter", "x.com": "X",
};

// 已知动态字段标签（和你 CSV 表头对齐）
const KNOWN_DYNAMIC_LABELS: Record<string, string> = {
  x: "X", twitter: "X", "x账号": "X",
  youtube: "YouTube", "油管": "YouTube",
  tiktok: "TikTok", "抖音国际版": "TikTok",
  instagram: "Instagram", ig: "Instagram",
  "其他社媒": "其他社媒",
  discord: "Discord账号", "discord账号": "Discord账号", "discord id": "Discord账号",
  "国家": "国家", country: "国家",
};

// 社媒类字段：总是尝试提取干净链接
const SOCIAL_LABELS = new Set(["X", "YouTube", "TikTok", "Instagram", "其他社媒"]);

/** 从单元格提取干净 URL；含 @handle 的 X 格式也转换 */
function extractUrl(raw: string, hint?: string): string {
  const urlMatch = raw.match(/https?:\/\/[^\s,，；]+/i);
  if (urlMatch) return urlMatch[0];
  // X / Twitter 文字格式 (@handle)
  if (hint === "X" || raw.includes("/ X") || raw.includes("twitter")) {
    const h = raw.match(/@([A-Za-z0-9_]+)/);
    if (h) return `https://x.com/${h[1]}`;
  }
  return raw;
}

export class RuleParser implements CreatorParser {
  readonly name = "rule";

  async parse(rawText: string, knownFields: FormField[]): Promise<ParsedCreator> {
    const fields: ParsedField[] = [];
    const seenKeys = new Set<string>();

    const lines = rawText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

    for (const line of lines) {
      // 匹配 "标签: 值" / "标签：值" / "标签 - 值" / "标签\t值"
      const m = line.match(/^(.{1,20}?)\s*[:：\-—\t]\s*(.+)$/);
      if (m) {
        const rawLabel = m[1].trim();
        const value = m[2].trim();
        if (!value) continue;

        const coreKey = matchCoreField(rawLabel);
        if (coreKey && !seenKeys.has(coreKey)) {
          fields.push({ label: CORE_FIELDS[coreKey].label, value, coreKey, confidence: 0.9 });
          seenKeys.add(coreKey);
          continue;
        }

        // 动态字段：归一化 label
        const normLabel = rawLabel.toLowerCase().replace(/\s/g, "");
        const mappedLabel = KNOWN_DYNAMIC_LABELS[normLabel] ?? rawLabel;
        if (!seenKeys.has(mappedLabel)) {
          // 社媒类字段总是尝试提取干净链接(含 @handle 文字格式)
          const isSocial = SOCIAL_LABELS.has(mappedLabel);
          const cleanValue = isSocial || URL_RE.test(value) ? extractUrl(value, mappedLabel) : value;
          const known = knownFields.some(f => f.label === mappedLabel);
          fields.push({ label: mappedLabel, value: cleanValue, coreKey: null, confidence: known ? 0.85 : 0.65 });
          seenKeys.add(mappedLabel);
        }
        continue;
      }

      // 无标签行：启发式检测
      if (!seenKeys.has("email")) {
        const e = line.match(EMAIL_RE);
        if (e) { fields.push({ label: "邮箱", value: e[0], coreKey: "email", confidence: 0.95 }); seenKeys.add("email"); continue; }
      }
      // URL 行：猜平台
      if (URL_RE.test(line)) {
        const url = extractUrl(line);
        for (const [kw, label] of Object.entries(KNOWN_DYNAMIC_LABELS)) {
          if (url.toLowerCase().includes(kw) && !seenKeys.has(label)) {
            fields.push({ label, value: url, coreKey: null, confidence: 0.8 });
            seenKeys.add(label);
            break;
          }
        }
        continue;
      }
      // 短文本猜姓名
      if (!seenKeys.has("name") && line.length <= 20) {
        const lower = line.toLowerCase();
        const isPlatformKw = Object.keys(PLATFORM_KEYWORDS).some(k => lower.includes(k));
        if (!isPlatformKw) {
          fields.push({ label: "姓名", value: line, coreKey: "name", confidence: 0.5 });
          seenKeys.add("name");
        }
      }
    }

    return { fields, provider: this.name };
  }
}
