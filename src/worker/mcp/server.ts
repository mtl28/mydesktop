import type { UserRecord } from "../../shared/types";
import { AppError, AgentHub } from "../services";
import { MCP_TOOLS } from "./tools";

const PROTOCOL_VERSION = "2025-03-26";

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export async function handleMcpRequest(options: {
  request: Request;
  hub: AgentHub;
  user: UserRecord;
}): Promise<Response> {
  const { request, hub, user } = options;

  if (request.method === "GET") {
    return new Response("Method Not Allowed", { status: 405, headers: corsHeaders() });
  }

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }

  if (request.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405, headers: corsHeaders() });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonRpcError(null, -32700, "Parse error", 400);
  }

  if (Array.isArray(payload)) {
    const responses = [];
    for (const item of payload) {
      const result = await dispatch(item as JsonRpcRequest, hub, user);
      if (result) responses.push(result);
    }
    if (!responses.length) return new Response(null, { status: 202, headers: corsHeaders() });
    return json(responses);
  }

  const message = payload as JsonRpcRequest;
  if (!message.method) {
    return new Response(null, { status: 202, headers: corsHeaders() });
  }
  if (message.id === undefined) {
    await dispatch(message, hub, user);
    return new Response(null, { status: 202, headers: corsHeaders() });
  }

  const result = await dispatch(message, hub, user);
  return json(result);
}

async function dispatch(message: JsonRpcRequest, hub: AgentHub, user: UserRecord) {
  const id = message.id ?? null;
  try {
    switch (message.method) {
      case "initialize":
        return {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: "mydesktop", version: "0.1.0" },
            instructions:
              "mydesktop 是跨平台 Agent 仓库。先 list_agents / pull_agent 获取精简包，需要原文时再 expand_detail。push_agent 类似 git push。",
          },
        };
      case "notifications/initialized":
      case "notifications/cancelled":
        return null;
      case "ping":
        return { jsonrpc: "2.0", id, result: {} };
      case "tools/list":
        return { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } };
      case "tools/call":
        return { jsonrpc: "2.0", id, result: await callTool(hub, user, message.params ?? {}) };
      default:
        return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${message.method}` } };
    }
  } catch (error) {
    const err = error as AppError;
    return {
      jsonrpc: "2.0",
      id,
      result: {
        content: [{ type: "text", text: err.message || "工具调用失败" }],
        isError: true,
      },
    };
  }
}

async function callTool(hub: AgentHub, user: UserRecord, params: Record<string, unknown>) {
  const name = String(params.name ?? "");
  const args = (params.arguments ?? {}) as Record<string, unknown>;

  let data: unknown;
  switch (name) {
    case "list_agents":
      data = await hub.listAgents(user, {
        category: str(args.category),
        tag: str(args.tag),
        query: str(args.query),
        includeArchived: Boolean(args.include_archived),
      });
      break;
    case "push_agent":
      data = await hub.pushAgent(user, {
        slug: str(args.slug),
        name: String(args.name ?? ""),
        description: str(args.description),
        category: str(args.category),
        tags: Array.isArray(args.tags) ? args.tags.map(String) : undefined,
        visibility: args.visibility === "shared" ? "shared" : args.visibility === "private" ? "private" : undefined,
        persona: str(args.persona),
        skills: Array.isArray(args.skills) ? (args.skills as never) : undefined,
        message: str(args.message),
      });
      break;
    case "pull_agent":
      data = await hub.pullAgent(user, String(args.slug ?? ""), str(args.target_model));
      break;
    case "commit_memory":
      data = await hub.commitMemory(user, {
        agentSlug: String(args.agent_slug ?? ""),
        title: String(args.title ?? ""),
        content: String(args.content ?? ""),
        scope: args.scope === "private" ? "private" : "shared",
        tags: Array.isArray(args.tags) ? args.tags.map(String) : undefined,
        category: str(args.category),
      });
      break;
    case "search_knowledge":
      data = await hub.searchKnowledge(user, {
        query: String(args.query ?? ""),
        agentSlug: str(args.agent_slug),
        includeArchived: Boolean(args.include_archived),
        limit: typeof args.limit === "number" ? args.limit : undefined,
      });
      break;
    case "expand_detail":
      data = await hub.expandDetail(user, String(args.kind ?? ""), String(args.id ?? ""));
      break;
    case "archive_item":
      data = await hub.archiveItem(user, args.kind as never, String(args.id ?? ""), args.archived !== false);
      break;
    case "summarize_agent":
      data = await hub.summarizeAgent(user, { agentSlug: str(args.agent_slug), category: str(args.category) });
      break;
    default:
      throw new AppError(`未知工具: ${name}`);
  }

  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
    isError: false,
  };
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.length ? value : undefined;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders() },
  });
}

function jsonRpcError(id: string | number | null, code: number, message: string, status: number): Response {
  return json({ jsonrpc: "2.0", id, error: { code, message } }, status);
}

export function corsHeaders(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Expose-Headers": "Mcp-Session-Id",
  };
}
