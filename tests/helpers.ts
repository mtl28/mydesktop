import { createApp } from "../src/worker/app";
import { MemoryStore, DEMO_USER } from "../src/worker/store/memory";

export async function createTestApp() {
  const store = new MemoryStore();
  await store.ensureUser(DEMO_USER);
  const app = createApp(store, {});
  return { app, store, user: DEMO_USER };
}

export async function mcp(
  app: ReturnType<typeof createApp>,
  method: string,
  params?: Record<string, unknown>,
  id: number | string = 1,
) {
  const response = await app.request("/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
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
