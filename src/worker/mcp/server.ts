import { rejectSecretPayload } from "../../shared/canonical.js";
import type { UserRecord } from "../../shared/types.js";
import { NotesVault } from "../notes.js";
import { AppError, AgentHub } from "../services.js";
import { MCP_TOOLS } from "./tools.js";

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
  notes: NotesVault;
  user: UserRecord;
}): Promise<Response> {
  const { request, hub, notes, user } = options;

  if (request.method === "GET") {
    return new Response("Method Not Allowed", { status: 405, headers: corsHeaders() });
  }

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }

  if (request.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405, headers: corsHeaders() });
  }

  const length = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(length) && length > 1_000_000) {
    return jsonRpcError(null, -32600, "Request too large", 413);
  }

  let payload: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 1_000_000) return jsonRpcError(null, -32600, "Request too large", 413);
    payload = JSON.parse(raw);
  } catch {
    return jsonRpcError(null, -32700, "Parse error", 400);
  }

  if (Array.isArray(payload)) {
    const responses = [];
    for (const item of payload) {
      const result = await dispatch(item as JsonRpcRequest, hub, notes, user);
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
    await dispatch(message, hub, notes, user);
    return new Response(null, { status: 202, headers: corsHeaders() });
  }

  const result = await dispatch(message, hub, notes, user);
  return json(result);
}

async function dispatch(message: JsonRpcRequest, hub: AgentHub, notes: NotesVault, user: UserRecord) {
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
            serverInfo: { name: "athelenena", version: "0.1.0" },
            instructions:
              "athelenena 是跨平台 Agent 仓库。用 push_agent 从当前对话推送完整 bot：名称、描述、人设、skills、共享记忆、知识和来源平台。pull_agent 会原样返回 canonical 快照，并另附目标平台适配文本。需要原文时再 expand_detail。不要把密钥写入快照。",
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
        return { jsonrpc: "2.0", id, result: await callTool(hub, notes, user, message.params ?? {}) };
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

async function callTool(hub: AgentHub, notes: NotesVault, user: UserRecord, params: Record<string, unknown>) {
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
      try {
        rejectSecretPayload(args);
      } catch (error) {
        throw new AppError(error instanceof Error ? error.message : "快照不能包含密钥");
      }
      data = await hub.pushAgent(user, {
        slug: str(args.slug),
        name: String(args.name ?? ""),
        description: str(args.description),
        category: str(args.category),
        tags: Array.isArray(args.tags) ? args.tags.map(String) : undefined,
        visibility: args.visibility === "shared" ? "shared" : args.visibility === "private" ? "private" : undefined,
        persona: str(args.persona),
        skills: Array.isArray(args.skills) ? (args.skills as never) : undefined,
        sourcePlatform: str(args.source_platform),
        sourceModel: str(args.source_model),
        sourceAgentId: str(args.source_agent_id),
        sharedMemories: args.shared_memories,
        knowledge: args.knowledge,
        limits: args.limits,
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
    case "save_note":
      data = await notes.saveNote(user, {
        title: String(args.title ?? ""),
        content: String(args.content ?? ""),
        folder: str(args.folder),
        tags: Array.isArray(args.tags) ? args.tags.map(String) : undefined,
        citationRef: str(args.citation_ref),
        visibility: args.visibility === "shared" ? "shared" : "private",
        sourcePlatform: str(args.source_platform),
        sourceModel: str(args.source_model),
        sourceAgentId: str(args.source_agent_id) ?? null,
        isStarred: Boolean(args.starred),
      });
      break;
    case "search_notes":
      data = await notes.listNotes(user, {
        query: str(args.query),
        folder: str(args.folder),
        tag: str(args.tag),
        starred: Boolean(args.starred),
        includeArchived: Boolean(args.include_archived),
      });
      break;
    case "get_note": {
      const key = str(args.id) || str(args.slug) || str(args.title);
      if (!key) throw new AppError("请提供 id、slug 或 title");
      try {
        data = await notes.getNote(user, key);
      } catch {
        const found = await notes.resolveWikilink(user, key);
        if (!found) throw new AppError("笔记不存在", 404);
        data = await notes.getNote(user, found.id);
      }
      break;
    }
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
    "Access-Control-Allow-Origin": "null",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Expose-Headers": "Mcp-Session-Id",
  };
}
