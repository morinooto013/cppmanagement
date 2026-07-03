import type { CreatorParser } from "./types";
import { RuleParser } from "./ruleParser";
import { LlmParser } from "./llmParser";

/**
 * 按环境变量 PARSER_PROVIDER 选择解析器。
 * rule(默认)| zhipu | deepseek | openai。未识别的值回退到规则解析。
 */
export function getParser(): CreatorParser {
  const provider = (process.env.PARSER_PROVIDER ?? "rule").toLowerCase();
  switch (provider) {
    case "zhipu":
      return new LlmParser("zhipu");
    case "deepseek":
      return new LlmParser("deepseek");
    case "openai":
      return new LlmParser("openai");
    case "rule":
    default:
      return new RuleParser();
  }
}

export type { CreatorParser, ParsedCreator, ParsedField } from "./types";
