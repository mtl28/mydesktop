import { type FormEvent, useEffect, useMemo, useState } from "react";
import { api } from "../api";

interface TokenRow {
  id: string;
  name: string;
  tokenPrefix: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export function McpConnectPage({ publicOrigin }: { publicOrigin: string }) {
  const [tokens, setTokens] = useState<TokenRow[]>([]);
  const [name, setName] = useState("Cursor / Claude");
  const [freshToken, setFreshToken] = useState("");
  const [copied, setCopied] = useState("");
  const endpoint = useMemo(() => `${publicOrigin || window.location.origin}/mcp`, [publicOrigin]);

  async function refresh() {
    const data = await api<{ tokens: TokenRow[] }>("/api/tokens");
    setTokens(data.tokens);
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function createToken(event: FormEvent) {
    event.preventDefault();
    const data = await api<{ token: string }>("/api/tokens", { method: "POST", body: JSON.stringify({ name }) });
    setFreshToken(data.token);
    await refresh();
  }

  async function copy(label: string, value: string) {
    await navigator.clipboard.writeText(value);
    setCopied(label);
  }

  const claudeConfig = `{
  "mcpServers": {
    "athelenena": {
      "url": "${endpoint}",
      "headers": {
        "Authorization": "Bearer ${freshToken || "<YOUR_API_TOKEN>"}"
      }
    }
  }
}`;

  const cursorConfig = `{
  "mcpServers": {
    "athelenena": {
      "url": "${endpoint}",
      "headers": {
        "Authorization": "Bearer ${freshToken || "<YOUR_API_TOKEN>"}"
      }
    }
  }
}`;

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-4 py-6">
      <div>
        <h1 className="text-2xl font-semibold">MCP 连接</h1>
        <p className="mt-2 text-sm text-muted">把 Agent 仓库接到 Claude、ChatGPT 或 Cursor。对话里即可 `push` / `pull`，效果类似 git。</p>
      </div>

      <section className="rounded-2xl border border-line bg-white p-5">
        <h2 className="mb-2 font-semibold">Remote MCP 地址</h2>
        <div className="flex flex-wrap items-center gap-2">
          <code className="rounded-lg bg-paper px-3 py-2 text-sm">{endpoint}</code>
          <button className="rounded-lg border border-line px-3 py-2 text-sm" onClick={() => void copy("endpoint", endpoint)}>
            复制地址
          </button>
        </div>
        <p className="mt-2 text-xs text-muted">传输协议：Streamable HTTP。应用层请求头使用 `Authorization: Bearer &lt;token&gt;`。在对话里调用 `push_agent` 推送完整 bot，`pull_agent` 会原样返回规范快照。</p>
        <p className="mt-2 text-xs text-muted">当前在线演示是私有站点。托管门禁会先要求登录，外部 MCP 客户端只带应用 Token 时到不了 `/mcp`。网站其余页面继续保持登录后才能打开。演示数据保存在内存中，服务重启后不会保留。</p>
      </section>

      <section className="rounded-2xl border border-line bg-white p-5">
        <h2 className="mb-3 font-semibold">API Token</h2>
        <form onSubmit={createToken} className="mb-4 flex flex-wrap gap-2">
          <input className="rounded-lg border border-line px-3 py-2" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="rounded-lg bg-accent px-4 py-2 text-white">创建 Token</button>
        </form>
        {freshToken ? (
          <div className="mb-4 rounded-xl bg-accent-soft p-3 text-sm">
            请立即复制，离开页面后无法再次查看：
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <code>{freshToken}</code>
              <button className="rounded-lg border border-line bg-white px-2 py-1" onClick={() => void copy("token", freshToken)}>
                复制 Token
              </button>
            </div>
          </div>
        ) : null}
        <div className="space-y-2">
          {tokens.map((token) => (
            <div key={token.id} className="flex items-center justify-between rounded-xl border border-line px-3 py-2 text-sm">
              <div>
                <div className="font-medium">{token.name}</div>
                <div className="text-xs text-muted">
                  {token.tokenPrefix}… · {token.revokedAt ? "已吊销" : "有效"}
                </div>
              </div>
              {!token.revokedAt ? (
                <button
                  className="text-accent"
                  onClick={() => {
                    void api(`/api/tokens/${token.id}/revoke`, { method: "POST" }).then(refresh);
                  }}
                >
                  吊销
                </button>
              ) : null}
            </div>
          ))}
        </div>
      </section>

      <Guide title="Claude" body={`在 Claude Desktop / Claude Connectors 中添加 Remote MCP：\nURL: ${endpoint}\nHeader: Authorization: Bearer <token>\n\n也可写入配置：\n${claudeConfig}`} onCopy={() => void copy("claude", claudeConfig)} />
      <Guide
        title="ChatGPT"
        body={`ChatGPT 连接器 / Apps SDK 使用同一 Streamable HTTP 端点：\n1. 打开 ChatGPT → 设置 → 连接器 / MCP\n2. 添加自定义连接器，URL 填写 ${endpoint}\n3. 认证方式选择自定义 Header：Authorization = Bearer <token>\n4. 连接成功后即可调用 list_agents、pull_agent、push_agent 等工具。`}
        onCopy={() => void copy("chatgpt", endpoint)}
      />
      <Guide title="Cursor" body={`在 Cursor Settings → MCP 中添加：\n${cursorConfig}\n保存后启用 athelenena，即可在对话中同步 Agent。`} onCopy={() => void copy("cursor", cursorConfig)} />
      {copied ? <div className="text-sm text-accent">已复制 {copied}</div> : null}
    </div>
  );
}

function Guide({ title, body, onCopy }: { title: string; body: string; onCopy: () => void }) {
  return (
    <section className="rounded-2xl border border-line bg-white p-5">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-semibold">{title}</h2>
        <button className="text-sm text-accent" onClick={onCopy}>
          复制说明
        </button>
      </div>
      <pre className="whitespace-pre-wrap text-sm text-muted">{body}</pre>
    </section>
  );
}
