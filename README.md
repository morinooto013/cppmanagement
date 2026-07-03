# 创作者管理平台

集中管理创作者:汇总 Google 表单回复、整段粘贴自动识别录入、统计与查询。

<!-- deployed on Vercel -->


## 技术栈

Next.js 16 (App Router) · TypeScript · Tailwind 4 · Drizzle ORM + Supabase(Postgres) · TanStack Table · Recharts · googleapis

## 本地起步(无需任何密钥)

```bash
npm install
npm run dev
```

打开 http://localhost:3000 。**未配置 `DATABASE_URL` 时自动使用种子数据**,可以直接浏览仪表盘、创作者列表、详情,以及试用「粘贴录入」的识别预览(保存需要数据库)。

## 核心设计

- **应对表单字段一直变**:核心字段(姓名/邮箱/主平台/粉丝数/状态)独立成列,其余动态字段全部存进 `creators.data`(jsonb)。表单新增问题时无需改表结构,新字段自动登记到 `form_fields`。
- **粘贴解析可插拔**:`PARSER_PROVIDER` 切换 `rule`(默认,无需 key)/ `claude` / `openai`。解析后给出**可编辑预览**,确认无误再入库。
- **同步幂等**:用 Sheet 行号作 `sourceRowId`,重复同步只更新不重复导入。

## 配置数据库(Supabase)

1. 在 [supabase.com](https://supabase.com) 建项目。
2. Project Settings → Database → Connection string → URI(Vercel 用 **transaction pooler**,端口 6543)。
3. 复制 `.env.example` 为 `.env.local`,填入 `DATABASE_URL`。
4. 建表:

```bash
npm run db:push
```

## 配置 Google 表单同步

1. [Google Cloud Console](https://console.cloud.google.com) → 新建项目 → 启用 **Google Sheets API**。
2. 创建**服务账号**,生成 JSON 密钥。
3. 打开表单回复关联的 Google Sheet → 共享 → 把服务账号邮箱(`xxx@xxx.iam.gserviceaccount.com`)加为**查看者**。
4. 在 `.env.local` 填:
   - `GOOGLE_SERVICE_ACCOUNT_JSON`(整段 JSON),或 `GOOGLE_CLIENT_EMAIL` + `GOOGLE_PRIVATE_KEY`
   - `GOOGLE_SHEET_ID`(表格 URL 中 `/d/` 与 `/edit` 之间那段)
   - `GOOGLE_SHEET_RANGE`(默认 `A:Z`)
5. 进入 `/sync` 页点「立即同步」,或等待定时同步。

## 定时同步

`vercel.json` 已配置每小时触发 `/api/sync`。设置 `CRON_SECRET` 后,该接口会校验 `Authorization: Bearer <secret>`(Vercel Cron 自动携带)。

## 启用 AI 解析

接口已在 `src/lib/parse/llmParser.ts` 预留。填入 `ANTHROPIC_API_KEY`(或 `OPENAI_API_KEY`)、把 `PARSER_PROVIDER` 设为 `claude`/`openai`,并补全 `LlmParser.parse` 中的模型调用即可。未配置 key 时会自动降级为规则解析,流程不中断。

## 目录结构

```
src/
  app/
    page.tsx              仪表盘
    creators/             列表 + 详情
    add/                  粘贴录入
    sync/                 同步与日志
    api/{parse,creators,sync}/  接口
  components/             UI 组件
  lib/
    db/                   Drizzle schema + 连接
    parse/                解析器(types/rule/llm/index)
    sync/                 Sheet 同步逻辑
    google/               Sheets 读取
    fields.ts             核心/动态字段映射(同步与解析共用)
    data.ts               数据访问(带种子回退)
    format.ts             展示格式化
```

## 部署

推到 GitHub → Vercel 导入 → 配置上述环境变量 → 部署。Cron 自动生效。
