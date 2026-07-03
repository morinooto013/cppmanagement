import { NextResponse } from "next/server";

// 参与查重的动态身份字段（等级、国家、粉丝数不算）
const IDENTITY_DYNAMIC = ["X", "YouTube", "TikTok", "Instagram", "其他社媒", "Discord账号"];

/** 归一化：去空白、小写、去掉链接协议/www/尾部斜杠/查询串 */
function norm(v: unknown): string {
  let s = String(v ?? "").trim().toLowerCase();
  if (!s) return "";
  s = s.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "").replace(/\?.*$/, "");
  return s;
}

export async function POST() {
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ error: "尚未配置 DATABASE_URL" }, { status: 503 });
  }
  try {
    const { db, schema } = await import("@/lib/db");
    const all = await db.select().from(schema.creators);

    // 每个创作者 → 一组「字段:归一化值」身份键
    const keysOf = (c: typeof all[number]): { field: string; key: string }[] => {
      const data = (c.data ?? {}) as Record<string, unknown>;
      const out: { field: string; key: string }[] = [];
      const email = norm(c.email);
      if (email) out.push({ field: "邮箱", key: `邮箱|${email}` });
      const name = norm(c.name);
      if (name) out.push({ field: "ID", key: `ID|${name}` });
      for (const f of IDENTITY_DYNAMIC) {
        const v = norm(data[f]);
        if (v) out.push({ field: f, key: `${f}|${v}` });
      }
      return out;
    };

    // 并查集：任一身份键相同则合并到同一组
    const parent = new Map<string, string>();
    const find = (x: string): string => {
      while (parent.get(x) !== x) {
        parent.set(x, parent.get(parent.get(x)!)!);
        x = parent.get(x)!;
      }
      return x;
    };
    const union = (a: string, b: string) => { parent.set(find(a), find(b)); };

    for (const c of all) parent.set(c.id, c.id);

    // 身份键 → 第一个拥有它的创作者 id；以及该键匹配到的字段
    const keyOwner = new Map<string, string>();
    const matchedFieldByPair = new Map<string, Set<string>>(); // "idA|idB" → 字段集合

    for (const c of all) {
      for (const { field, key } of keysOf(c)) {
        const owner = keyOwner.get(key);
        if (owner && owner !== c.id) {
          union(owner, c.id);
          const pk = [owner, c.id].sort().join("|");
          if (!matchedFieldByPair.has(pk)) matchedFieldByPair.set(pk, new Set());
          matchedFieldByPair.get(pk)!.add(field);
        } else if (!owner) {
          keyOwner.set(key, c.id);
        }
      }
    }

    // 按根分组
    const groups = new Map<string, typeof all>();
    for (const c of all) {
      const r = find(c.id);
      if (!groups.has(r)) groups.set(r, []);
      groups.get(r)!.push(c);
    }

    // 只保留 size>=2 的组，附带匹配字段
    const result = [];
    for (const members of groups.values()) {
      if (members.length < 2) continue;
      const fields = new Set<string>();
      for (let i = 0; i < members.length; i++) {
        for (let j = i + 1; j < members.length; j++) {
          const pk = [members[i].id, members[j].id].sort().join("|");
          matchedFieldByPair.get(pk)?.forEach((f) => fields.add(f));
        }
      }
      result.push({
        matchedOn: [...fields],
        members: members.map((m) => ({ id: m.id, name: m.name, email: m.email })),
      });
    }
    result.sort((a, b) => b.members.length - a.members.length);

    return NextResponse.json({ groups: result, total: all.length });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "检测失败" }, { status: 500 });
  }
}
