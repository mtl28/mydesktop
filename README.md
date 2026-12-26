# athelenena

**GitHub for Agents**：跨平台 Agent / Bot 仓库、记忆与知识中枢。你可以在 ChatGPT、Claude、Gemini、Cursor 等平台之间，通过对话完成类似 `git push` / `git pull` 的同步，并用 Web 界面管理版本、知识库与 MCP 连接。

产品展示名为 **athelenena**。GitHub 仓库仍为 [`mtl28/mydesktop`](https://github.com/mtl28/mydesktop)。

未配置 Supabase 时，应用进入**演示模式**（内存存储）。本地开发会使用模拟登录用户；在线演示需要先登录，每位登录用户的数据互相隔离。`/mcp` 始终要求 `Authorization: Bearer <API Token>`。在线私有演示还会先经过托管登录门禁，外部客户端只带应用 Token 时会被拒绝。正式使用请接上 Supabase 免费档。

## 功能一览

- Agent 仓库：`slug` / 分类 / 标签 / 可见性 / 归档，Persona 与 Skills，提交历史、差异对比、一键回滚
- `pull_agent` 模型适配：`claude` | `gpt` | `gemini` | `generic`
- 知识库：上传 PDF、DOCX、XLSX/CSV、Markdown、TXT 到 Supabase Storage，抽取文本并分块检索
- 全文检索开箱即用；配置 embedding key 后启用 `pgvector` 语义搜索，失败时自动回退
- 分层记忆：`shared` 随仓库同步；`private` 仅本人可见，导出 / 分享 / 复刻时自动排除
- 归类、归档、汇总：分类与标签、归档开关、单 Agent 交接摘要、分类 digest
- 双层压缩：存储层 gzip（Workers 可用的 `CompressionStream`），上下文层 `pull_agent` 返回精简包，`expand_detail` 按需展开原文
- Remote MCP（`/mcp`，Streamable HTTP），Bearer Token 认证
- 内置多模型对话工作台（BYOK）：可配置 OpenAI / Claude / Gemini / DeepSeek / OpenRouter / 自定义兼容接口，并挂载 Agent 上下文
- 类 Obsidian 学术笔记库：文件夹、标签、星标、LaTeX、`[[wikilinks]]`、反向链接，以及从对话一键「记为笔记」
- 中文 Web 管理界面

## 本地运行

需要 Node.js 20+。

```bash
npm install
npm run dev
```

浏览器打开终端里给出的本地地址。此时若未配置 Supabase，会自动进入演示模式，并使用本地模拟登录用户。

常用脚本：

```bash
npm run typecheck
npm test
npm run build
```

## 配置 Supabase

1. 新建一个 [Supabase](https://supabase.com) 免费项目。
2. 打开 **SQL Editor**，按顺序完整执行：
   - [`supabase/migrations/20251226000000_init.sql`](supabase/migrations/20251226000000_init.sql)
   - [`supabase/migrations/20251226010000_chat_byok.sql`](supabase/migrations/20251226010000_chat_byok.sql)
   - [`supabase/migrations/20251226020000_notes_vault.sql`](supabase/migrations/20251226020000_notes_vault.sql)
   - [`supabase/migrations/20251226030000_restrict_shared_read.sql`](supabase/migrations/20251226030000_restrict_shared_read.sql)
   这些脚本都是幂等的，可重复执行。
3. 在 **Authentication → Providers** 中启用 Email。
4. 在 **Storage** 中确认已存在私有 bucket `knowledge-files`（迁移脚本会创建）。
5. 复制 Project URL、`anon` key、`service_role` key。

在项目根目录创建 `.dev.vars`（Worker 本地密钥，勿提交）：

```bash
cp .dev.vars.example .dev.vars
```

填入：

```
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
OPENAI_API_KEY=
EMBEDDING_MODEL=text-embedding-3-small
PUBLIC_ORIGIN=http://localhost:5173
```

前端可选 `.env`：

```
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
```

`OPENAI_API_KEY` 为可选项。不配置时使用 Postgres 全文检索（演示模式为关键词检索），不影响上手。

## 部署到 Cloudflare

1. 登录 Wrangler：

```bash
npx wrangler login
```

2. 写入生产密钥：

```bash
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_ANON_KEY
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
# 可选
npx wrangler secret put OPENAI_API_KEY
npx wrangler secret put PUBLIC_ORIGIN
```

3. 构建并部署：

```bash
npm run deploy
```

配置文件见 [`wrangler.jsonc`](wrangler.jsonc)（同时提供等价的 [`wrangler.toml.example`](wrangler.toml.example)）。

### 绑定自定义域名

1. 将域名接入 Cloudflare，并确保该 zone 在当前账号下。
2. 编辑 `wrangler.jsonc`，取消注释并改成你的域名：

```jsonc
"routes": [
  { "pattern": "athelenena.example.com", "custom_domain": true }
]
```

3. 再次执行 `npm run deploy`。
4. 把 `PUBLIC_ORIGIN` 设为 `https://athelenena.example.com`，方便 MCP 连接页展示正确地址。

也可在 Cloudflare Dashboard → Workers → athelenena → Settings → Domains & Routes 中手动添加 Custom Domain。

## 内置多模型对话（BYOK）

1. 打开 **模型配置**，选择 OpenAI、Anthropic、Gemini、DeepSeek、OpenRouter 或 Custom OpenAI-compatible。
2. 填写 `base_url`、`model_id` 和你自己的 API Key。保存后接口只返回掩码（例如 `sk-****1234`），原始密钥不会回到前端。
3. 打开 **对话工作台**：
   - 顶部可选择挂载哪个 Agent，或进行不挂载的普通对话
   - 可随时切换底层模型
   - 发送消息时，Worker 会组装该 Agent 的 persona / skills、交接摘要，以及未归档的共享 + 私有记忆和相关知识
4. 对话中可以把某条消息写入共享或私有记忆，也可以一键更新 Agent 交接摘要，或归档并 gzip 压缩整个会话。
5. 未配置任何 Key 时，可直接使用内置 **Demo 演示模型**，无需付费 API。

Worker 会按提供商调用：
- OpenAI 兼容：`/chat/completions`（OpenAI、DeepSeek、OpenRouter、Custom）
- Anthropic：Messages API
- Gemini：`generateContent` / `streamGenerateContent`

## 学术笔记库

1. 打开 **笔记库**，用左侧文件夹树、标签和星标筛选笔记。
2. 编辑器支持 Markdown、代码块，以及 KaTeX 渲染的 `$...$` / `$$...$$` 公式。
3. 使用 `[[笔记标题]]` 建立双向链接；点击可跳转或创建缺失笔记。右侧/下方会显示反向链接。
4. 可导出 Obsidian 兼容的 `.md`（含 YAML frontmatter）。
5. 在 **对话工作台** 的助手回复上点击 **记为笔记**，选择文件夹、标签和引用后写入笔记库。
6. 演示模式会为每位登录用户预置 3 篇学术样例笔记，其中包含 LaTeX 推导和 wikilink。

外部平台可通过 MCP 记笔记：

- `save_note`：保存回答/推导，自动解析 wikilink 并 gzip 压缩
- `search_notes`：按关键词、文件夹、标签、星标检索，默认排除归档
- `get_note`：解压返回全文与反向链接

## 连接 Claude / ChatGPT / Cursor

1. 打开 Web 界面的 **MCP 连接** 页。
2. 创建一个 API Token，并立即复制（只显示一次）。
3. MCP 端点：`https://<你的域名或 workers.dev>/mcp`
4. 认证头：`Authorization: Bearer <token>`
5. 传输协议：Streamable HTTP

### Claude

在 Claude Desktop 或 Connectors 中添加 Remote MCP：

```json
{
  "mcpServers": {
    "athelenena": {
      "url": "https://athelenena.example.com/mcp",
      "headers": {
        "Authorization": "Bearer md_xxx"
      }
    }
  }
}
```

### ChatGPT

1. 打开 ChatGPT 设置中的连接器 / MCP。
2. 添加自定义连接器，URL 填 `https://athelenena.example.com/mcp`。
3. 使用自定义 Header：`Authorization: Bearer md_xxx`。
4. 连接后即可调用 `list_agents`、`pull_agent`、`push_agent` 等工具。

### Cursor

Cursor Settings → MCP，加入与上面相同的 `mcpServers` 配置，保存并启用。

## MCP 工具

| 工具 | 作用 |
| --- | --- |
| `list_agents` | 列出 Agent，可按分类 / 标签过滤 |
| `push_agent` | 从源平台推送 Agent，保存与目标平台无关的规范快照 |
| `pull_agent` | 原样返回规范快照，并附带 `target_model` 适配视图 |
| `commit_memory` | 写入共享或私有记忆 |
| `search_knowledge` | 检索知识库与记忆 |
| `expand_detail` | 按 ID 展开完整原文 |
| `archive_item` | 归档或取消归档 |
| `summarize_agent` | 生成交接摘要或分类汇总 |
| `save_note` | 把回答或推导写入学术笔记库 |
| `search_notes` | 检索笔记库 |
| `get_note` | 读取笔记全文与反向链接 |

推荐对话节奏：`pull_agent` 拿到精简包 → 需要细节时 `expand_detail` → 有新结论时 `commit_memory` / `push_agent`。值得长期保存的推导或论文笔记，再用 `save_note` 写入笔记库。

## 目录结构

```
src/web/                 React 管理界面
src/worker/              Hono Worker、REST API、MCP
src/shared/              压缩、抽取、模型适配、摘要
supabase/migrations/     幂等 SQL
tests/                   单元与集成测试
wrangler.jsonc           Cloudflare 部署配置
```

## 安全说明

- 浏览器只使用 Supabase anon key；`service_role` 仅存在于 Worker 密钥中。
- 数据表启用 RLS，按 `auth.uid()` 隔离。
- MCP Token 只保存 SHA-256 哈希，可在界面吊销。
- 私有记忆不会进入导出、共享读取或复刻结果。
- 模型 API Key 只保存在服务端；列表与保存接口一律返回掩码。
