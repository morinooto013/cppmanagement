import type { FormField } from "@/lib/db/schema";

/** 解析后的单个字段:label 用于展示,coreKey 标记是否归入核心字段。 */
export interface ParsedField {
  label: string;
  value: string;
  coreKey: string | null; // name/email/primaryPlatform/followerCount/status 或 null(动态字段)
  confidence: number; // 0-1,前端可据此提示用户重点核对
}

export interface ParsedCreator {
  fields: ParsedField[];
  provider: string; // 'rule' | 'claude' | 'openai',便于前端显示来源
}

/**
 * 粘贴解析器接口。所有 provider(规则/AI)都实现它,
 * 这样上层 API 和 UI 不关心底层用的是规则还是大模型。
 */
export interface CreatorParser {
  readonly name: string;
  /**
   * @param rawText   用户粘贴的原始文本
   * @param knownFields 已知表单字段,作为"目标字段清单"帮助对齐
   */
  parse(rawText: string, knownFields: FormField[]): Promise<ParsedCreator>;
}
