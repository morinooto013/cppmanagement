import { google } from "googleapis";

/**
 * 读取 Google Sheet,返回 { headers, rows },rows 为对象数组(键=表头)。
 * 认证:服务账号(只读)。把目标 Sheet 共享给服务账号邮箱即可。
 */
export async function readSheet(): Promise<{
  headers: string[];
  rows: Record<string, string>[];
}> {
  const sheetId = process.env.GOOGLE_SHEET_ID;
  if (!sheetId) throw new Error("GOOGLE_SHEET_ID 未配置");

  const auth = getAuth();
  const sheets = google.sheets({ version: "v4", auth });
  const range = process.env.GOOGLE_SHEET_RANGE ?? "A:Z";

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: sheetId,
    range,
  });

  const values = res.data.values ?? [];
  if (values.length === 0) return { headers: [], rows: [] };

  const headers = (values[0] as string[]).map((h) => String(h ?? "").trim());
  const rows: Record<string, string>[] = [];

  for (let i = 1; i < values.length; i++) {
    const row = values[i] as string[];
    if (!row || row.every((c) => !c)) continue; // 跳过空行
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = String(row[idx] ?? "").trim();
    });
    // 行号作为稳定标识(表单回复只追加不删除,行号稳定)
    obj.__rowId = `row_${i + 1}`;
    rows.push(obj);
  }

  return { headers, rows };
}

/** 构建服务账号认证。支持整段 JSON 或拆分的 email + private key。 */
function getAuth() {
  const scopes = ["https://www.googleapis.com/auth/spreadsheets.readonly"];

  const jsonRaw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (jsonRaw) {
    const creds = JSON.parse(jsonRaw);
    return new google.auth.GoogleAuth({ credentials: creds, scopes });
  }

  const clientEmail = process.env.GOOGLE_CLIENT_EMAIL;
  const privateKey = process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (clientEmail && privateKey) {
    return new google.auth.GoogleAuth({
      credentials: { client_email: clientEmail, private_key: privateKey },
      scopes,
    });
  }

  throw new Error(
    "Google 认证未配置:请设置 GOOGLE_SERVICE_ACCOUNT_JSON,或 GOOGLE_CLIENT_EMAIL + GOOGLE_PRIVATE_KEY"
  );
}
