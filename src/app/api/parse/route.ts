import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getParser } from "@/lib/parse";
import { getFormFields } from "@/lib/data";

const bodySchema = z.object({
  text: z.string().min(1, "粘贴内容不能为空").max(20_000),
});

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "参数错误" }, { status: 400 });
  }

  try {
    const fields = await getFormFields();
    const parser = getParser();
    const result = await parser.parse(parsed.data.text, fields);
    return NextResponse.json(result);
  } catch (e) {
    console.error("[parse] 解析失败", e);
    return NextResponse.json({ error: "解析失败,请稍后重试" }, { status: 500 });
  }
}
