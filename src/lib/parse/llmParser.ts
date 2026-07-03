import type { FormField } from "@/lib/db/schema";
import type { CreatorParser, ParsedCreator, ParsedField } from "./types";
import { RuleParser } from "./ruleParser";
import { CORE_FIELDS } from "@/lib/fields";

type Provider = "zhipu" | "deepseek" | "openai";

/** 各 provider 的 OpenAI 兼容端点与默认模型 */
const PROVIDER_CONFIG: Record<Provider, { baseUrl: string; model: string; envKey: string }> = {
  zhipu: {
    baseUrl: "https://open.bigmodel.cn/api/paas/v4/chat/completions",
    model: "glm-4-flash",
    envKey: "ZHIPU_API_KEY",
  },
  deepseek: {
    baseUrl: "https://api.deepseek.com/chat/completions",
    model: "deepseek-chat",
    envKey: "DEEPSEEK_API_KEY",
  },
  openai: {
    baseUrl: "https://api.openai.com/v1/chat/completions",
    model: "gpt-4o-mini",
    envKey: "OPENAI_API_KEY",
  },
};

// 目标字段清单：核心字段 + 你表里的固定动态字段，作为 AI 对齐目标
const TARGET_FIELDS = [
  { key: "name", label: "ID/姓名", core: "name" },
  { key: "email", label: "邮箱", core: "email" },
  { key: "status", label: "等级", core: "status" },
  { key: "X", label: "X(Twitter)链接", core: null },
  { key: "YouTube", label: "YouTube链接", core: null },
  { key: "TikTok", label: "TikTok链接", core: null },
  { key: "Instagram", label: "Instagram链接", core: null },
  { key: "其他社媒", label: "其他社媒链接(如Threads/Behance等)", core: null },
  { key: "Discord账号", label: "Discord账号", core: null },
  { key: "国家", label: "国家", core: null },
];

function buildPrompt(rawText: string): string {
  const fieldList = TARGET_FIELDS.map(f => `- ${f.key}（${f.label}）`).join("\n");
  return `你是一个创作者信息提取助手。下面是一段从表格/邮件/聊天里复制的创作者信息（可能是制表符分隔、逗号分隔或自由文本）。
请提取出以下目标字段，能识别多少填多少，识别不到的不要编造、直接省略：

${fieldList}

提取规则（严格遵守）：
- 【社媒字段只接受链接】X、YouTube、TikTok、Instagram、其他社媒 这五个字段的值【必须】以 http 开头。一个值如果不以 http 开头，绝对不能放进这些字段。
- 社媒链接按域名归类：x.com/twitter→X，youtube→YouTube，tiktok→TikTok，instagram→Instagram，其它链接（如 threads.net、behance.net）→其他社媒。可把 @handle 补全成完整 URL。
- 【裸字符串归 Discord】任何不以 http 开头、又不是邮箱、不是国家名、不是等级的字符串（如 paspastel、naosuke_85066、user_1234），它就是 Discord 账号，归到"Discord账号"。
- 一段信息里通常最多只有一个 Discord 账号（最后那个非链接、非邮箱的短串）。
- 国家可能是 emoji 国旗 + 文字，原样保留。
- 等级形如 L1/L2/L3/L4 或文字描述，原样保留。
- 不要提取任何 user_id 字段——Vidu user_id 需要后台查询，表单里不会出现。

只输出一个 JSON 对象，键是上面的字段 key，值是提取到的字符串。不要输出任何解释或 markdown 代码块。

待解析内容：
"""
${rawText}
"""`;
}

export class LlmParser implements CreatorParser {
  readonly name: string;
  private fallback = new RuleParser();
  private provider: Provider;

  constructor(provider: Provider) {
    this.provider = provider;
    this.name = provider;
  }

  async parse(rawText: string, knownFields: FormField[]): Promise<ParsedCreator> {
    const cfg = PROVIDER_CONFIG[this.provider];
    const apiKey = process.env[cfg.envKey];

    if (!apiKey) {
      const result = await this.fallback.parse(rawText, knownFields);
      return { ...result, provider: `${this.name}(未配置key,已降级为规则解析)` };
    }

    try {
      const res = await fetch(cfg.baseUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: cfg.model,
          messages: [{ role: "user", content: buildPrompt(rawText) }],
          temperature: 0.1,
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        console.error(`[${this.name}] API 错误`, res.status, errText);
        const result = await this.fallback.parse(rawText, knownFields);
        return { ...result, provider: `${this.name}(API错误,已降级为规则解析)` };
      }

      const json = await res.json();
      const content = json.choices?.[0]?.message?.content ?? "";
      const parsed = extractJson(content);

      if (!parsed) {
        const result = await this.fallback.parse(rawText, knownFields);
        return { ...result, provider: `${this.name}(解析失败,已降级为规则解析)` };
      }

      const fields = mapToFields(parsed);
      return { fields, provider: this.name };
    } catch (e) {
      console.error(`[${this.name}] 调用异常`, e);
      const result = await this.fallback.parse(rawText, knownFields);
      return { ...result, provider: `${this.name}(异常,已降级为规则解析)` };
    }
  }
}

/** 从模型输出里提取 JSON（容忍 ```json 包裹或多余文本）。 */
function extractJson(content: string): Record<string, unknown> | null {
  const cleaned = content.replace(/```json/gi, "").replace(/```/g, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    // 尝试抓第一个 {...}
    const m = cleaned.match(/\{[\s\S]*\}/);
    if (m) {
      try { return JSON.parse(m[0]); } catch { return null; }
    }
    return null;
  }
}

/** 把模型返回的 {key: value} 映射成 ParsedField[]，标记 coreKey。 */
function mapToFields(obj: Record<string, unknown>): ParsedField[] {
  const fields: ParsedField[] = [];
  for (const target of TARGET_FIELDS) {
    const raw = obj[target.key];
    if (raw == null || String(raw).trim() === "") continue;
    const value = String(raw).trim();
    const label = target.core
      ? CORE_FIELDS[target.core as keyof typeof CORE_FIELDS]?.label ?? target.key
      : target.key;
    fields.push({ label, value, coreKey: target.core, confidence: 0.9 });
  }
  return fields;
}
