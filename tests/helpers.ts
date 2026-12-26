import { createApp } from "../src/worker/app";
import { MemoryStore } from "../src/worker/store/memory";

const mcpTokens = new WeakMap<ReturnType<typeof createApp>, string>();

export async function createTestApp() {
  const store = new MemoryStore();
  const app = createApp(store, {});
  return { app, store };
}

export async function mcpToken(app: ReturnType<typeof createApp>): Promise<string> {
  const cached = mcpTokens.get(app);
  if (cached) return cached;
  const response = await app.request("/api/tokens", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "vitest" }),
  });
  const json = (await response.json()) as { token?: string; error?: string };
  if (!response.ok || !json.token) {
    throw new Error(json.error || `无法创建测试 Token (${response.status})`);
  }
  mcpTokens.set(app, json.token);
  return json.token;
}

export async function mcp(
  app: ReturnType<typeof createApp>,
  method: string,
  params?: Record<string, unknown>,
  id: number | string = 1,
) {
  const token = await mcpToken(app);
  const response = await app.request("/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  const json = (await response.json()) as McpResponse;
  return { response, json };
}

export async function callTool(app: ReturnType<typeof createApp>, name: string, args: Record<string, unknown> = {}) {
  const { json } = await mcp(app, "tools/call", { name, arguments: args });
  const text = json.result?.content?.[0]?.text ?? "";
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { json, data, isError: Boolean(json.result?.isError) };
}

interface McpResponse {
  result?: {
    serverInfo?: { name: string };
    tools?: { name: string }[];
    content?: { text?: string }[];
    isError?: boolean;
  };
}
