import { Hono } from "hono";
import { cors } from "hono/cors";
import type { EnvBindings, UserRecord } from "../shared/types.js";
import { resolveMcpUser, resolveWebUser } from "./auth.js";
import { corsHeaders, handleMcpRequest } from "./mcp/server.js";
import { ChatWorkbench, streamChat } from "./chat.js";
import { NotesVault } from "./notes.js";
import { AgentHub, AppError } from "./services.js";
import type { DataStore } from "./store/types.js";

type Variables = {
  user: UserRecord;
  hub: AgentHub;
  chat: ChatWorkbench;
  notes: NotesVault;
};

export function createApp(store: DataStore, env: EnvBindings = {}) {
  const app = new Hono<{ Bindings: EnvBindings; Variables: Variables }>();
  const hub = new AgentHub(store, env);
  const chat = new ChatWorkbench(store, hub);
  const notes = new NotesVault(store);

  app.use(
    "*",
    cors({
      origin: (origin, c) => {
        if (!origin) return "";
        if (env.PUBLIC_ORIGIN && origin === env.PUBLIC_ORIGIN) return origin;
        try {
          return origin === new URL(c.req.url).origin ? origin : "";
        } catch {
          return "";
        }
      },
      allowHeaders: ["Authorization", "Content-Type", "Accept", "Mcp-Session-Id", "MCP-Protocol-Version"],
      exposeHeaders: ["Mcp-Session-Id"],
    }),
  );

  app.get("/api/health", (c) =>
    c.json({
      ok: true,
      name: "athelenena",
      supabase: Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY),
      embeddings: Boolean(env.OPENAI_API_KEY),
    }),
  );

  app.get("/api/config", (c) =>
    c.json({
      supabaseUrl: env.SUPABASE_URL ?? "",
      supabaseAnonKey: env.SUPABASE_ANON_KEY ?? "",
      demoMode: !(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY),
      publicOrigin: env.PUBLIC_ORIGIN ?? "",
    }),
  );

  app.all("/mcp", async (c) => {
    const accept = c.req.header("accept") ?? "";
    if (c.req.method === "GET" && accept.includes("text/html")) {
      return c.redirect("/connect", 302);
    }
    try {
      const user = await resolveMcpUser(c.req.raw, hub, env, store);
      return handleMcpRequest({ request: c.req.raw, hub, notes, user });
    } catch (error) {
      const err = error as AppError;
      return new Response(JSON.stringify({ error: err.message }), {
        status: err.status ?? 401,
        headers: { "Content-Type": "application/json", ...corsHeaders() },
      });
    }
  });

  app.use("/api/*", async (c, next) => {
    const length = Number(c.req.header("content-length") ?? "0");
    if (Number.isFinite(length) && length > 12 * 1024 * 1024) throw new AppError("请求体过大", 413);
    if (c.req.path === "/api/health" || c.req.path === "/api/config") return next();
    const user = await resolveWebUser(c.req.raw, env, store);
    c.set("user", user);
    c.set("hub", hub);
    c.set("chat", chat);
    c.set("notes", notes);
    c.header("Cache-Control", "private, no-store");
    await next();
  });

  app.get("/api/me", (c) => c.json({ user: c.get("user"), demoMode: !(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) }));
  app.get("/api/stats", async (c) => c.json(await hub.stats(c.get("user"))));
  app.get("/api/categories", async (c) => c.json(await hub.listCategories(c.get("user"))));

  app.get("/api/agents", async (c) => {
    const agents = await hub.listAgents(c.get("user"), {
      category: c.req.query("category") || undefined,
      tag: c.req.query("tag") || undefined,
      query: c.req.query("query") || undefined,
      includeArchived: c.req.query("include_archived") === "true",
    });
    return c.json({ agents });
  });

  app.post("/api/agents", async (c) => {
    const body = await c.req.json();
    const agent = await hub.pushAgent(c.get("user"), body);
    return c.json({ agent });
  });

  app.get("/api/agents/:slug", async (c) => {
    const user = c.get("user");
    const agent = await hub.getAgent(user, c.req.param("slug"));
    const includeArchived = c.req.query("include_archived") === "true";
    const [memories, knowledge, commits] = await Promise.all([
      hub.listMemories(user, agent.slug, includeArchived),
      hub.listKnowledge(user, agent.slug, includeArchived),
      hub.listCommits(user, agent.slug),
    ]);
    return c.json({ agent, memories, knowledge, commits });
  });

  app.post("/api/agents/:slug/pull", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    return c.json(await hub.pullAgent(c.get("user"), c.req.param("slug"), body.target_model));
  });

  app.post("/api/agents/:slug/rollback", async (c) => {
    const body = await c.req.json();
    const agent = await hub.rollback(c.get("user"), c.req.param("slug"), String(body.commitId ?? ""));
    return c.json({ agent });
  });

  app.get("/api/agents/:slug/export", async (c) => c.json(await hub.exportAgent(c.get("user"), c.req.param("slug"))));

  app.post("/api/agents/:slug/fork", async (c) => c.json({ agent: await hub.forkAgent(c.get("user"), c.req.param("slug")) }));

  app.post("/api/agents/:slug/summarize", async (c) => c.json(await hub.summarizeAgent(c.get("user"), { agentSlug: c.req.param("slug") })));

  app.post("/api/digest", async (c) => {
    const body = await c.req.json();
    return c.json(await hub.summarizeAgent(c.get("user"), { category: String(body.category ?? "") }));
  });

  app.post("/api/agents/:slug/memories", async (c) => {
    const body = await c.req.json();
    const memory = await hub.commitMemory(c.get("user"), {
      agentSlug: c.req.param("slug"),
      title: String(body.title ?? ""),
      content: String(body.content ?? ""),
      scope: body.scope === "private" ? "private" : "shared",
      tags: body.tags,
      category: body.category,
    });
    return c.json({ memory });
  });

  app.post("/api/agents/:slug/knowledge", async (c) => {
    const body = await c.req.json();
    const item = await hub.addKnowledgeNote(c.get("user"), {
      agentSlug: c.req.param("slug"),
      title: String(body.title ?? ""),
      content: String(body.content ?? ""),
      tags: body.tags,
      category: body.category,
    });
    return c.json({ item });
  });

  app.post("/api/knowledge/upload", async (c) => {
    const form = await c.req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new AppError("缺少文件");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const item = await hub.uploadKnowledgeFile(c.get("user"), {
      agentSlug: String(form.get("agent_slug") ?? "") || undefined,
      title: String(form.get("title") ?? "") || undefined,
      fileName: file.name,
      mimeType: file.type,
      bytes,
      extractedText: String(form.get("extracted_text") ?? "") || undefined,
      tags: String(form.get("tags") ?? "")
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      category: String(form.get("category") ?? "") || undefined,
    });
    return c.json({ item });
  });

  app.get("/api/search", async (c) => {
    return c.json(
      await hub.searchKnowledge(c.get("user"), {
        query: c.req.query("q") ?? "",
        agentSlug: c.req.query("agent_slug") || undefined,
        includeArchived: c.req.query("include_archived") === "true",
      }),
    );
  });

  app.post("/api/archive", async (c) => {
    const body = await c.req.json();
    const item = await hub.archiveItem(c.get("user"), body.kind, String(body.id ?? ""), Boolean(body.archived));
    return c.json({ item });
  });

  app.post("/api/expand", async (c) => {
    const body = await c.req.json();
    return c.json(await hub.expandDetail(c.get("user"), String(body.kind ?? ""), String(body.id ?? "")));
  });

  app.get("/api/tokens", async (c) => c.json({ tokens: await hub.listTokens(c.get("user")) }));
  app.post("/api/tokens", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    return c.json(await hub.createToken(c.get("user"), String(body.name ?? "MCP Token")));
  });
  app.post("/api/tokens/:id/revoke", async (c) => c.json({ token: await hub.revokeToken(c.get("user"), c.req.param("id")) }));

  app.get("/api/providers/presets", (c) => c.json({ presets: chat.presets() }));
  app.get("/api/providers", async (c) => c.json({ providers: await chat.listProviders(c.get("user")) }));
  app.post("/api/providers", async (c) => {
    const body = await c.req.json();
    return c.json({ provider: await chat.saveProvider(c.get("user"), body) });
  });
  app.delete("/api/providers/:id", async (c) => c.json(await chat.deleteProvider(c.get("user"), c.req.param("id"))));

  app.get("/api/chat/sessions", async (c) =>
    c.json({ sessions: await chat.listSessions(c.get("user"), c.req.query("include_archived") === "true") }),
  );
  app.post("/api/chat/sessions", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    return c.json({ session: await chat.createSession(c.get("user"), body) });
  });
  app.get("/api/chat/sessions/:id", async (c) => c.json(await chat.getSession(c.get("user"), c.req.param("id"))));
  app.patch("/api/chat/sessions/:id", async (c) => {
    const body = await c.req.json();
    return c.json({ session: await chat.updateSession(c.get("user"), c.req.param("id"), body) });
  });
  app.post("/api/chat/sessions/:id/messages", async (c) => {
    const body = await c.req.json();
    const result = await chat.sendMessage(c.get("user"), c.req.param("id"), {
      content: String(body.content ?? ""),
      providerId: body.providerId,
      stream: Boolean(body.stream),
    });
    if (!result.stream) return c.json(result);

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (payload: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        try {
          send({ type: "user", message: result.userMessage, context: result.context });
          let reply = "";
          for await (const delta of streamChat({
            preset: result.resolved.publicProvider.preset,
            baseUrl: result.resolved.baseUrl,
            apiKey: result.resolved.apiKey,
            modelId: result.resolved.publicProvider.modelId,
            messages: result.llmMessages,
            stream: true,
          })) {
            reply += delta;
            send({ type: "delta", text: delta });
          }
          const assistantMessage = await chat.finishAssistantStream(
            c.get("user"),
            result.session,
            reply,
            result.resolved.publicProvider.id,
            result.resolved.publicProvider.modelId,
          );
          send({ type: "done", message: assistantMessage, session: result.session });
        } catch (error) {
          send({ type: "error", error: error instanceof Error ? error.message : "对话失败" });
        } finally {
          controller.close();
        }
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
      },
    });
  });
  app.post("/api/chat/sessions/:id/memory", async (c) => {
    const body = await c.req.json();
    return c.json({ memory: await chat.saveMessageToMemory(c.get("user"), c.req.param("id"), body) });
  });
  app.post("/api/chat/sessions/:id/handoff", async (c) => c.json(await chat.updateHandoffFromChat(c.get("user"), c.req.param("id"))));
  app.post("/api/chat/sessions/:id/archive", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    return c.json({ session: await chat.archiveSession(c.get("user"), c.req.param("id"), body.archived !== false) });
  });

  app.get("/api/notes", async (c) =>
    c.json({
      notes: await notes.listNotes(c.get("user"), {
        query: c.req.query("q") || undefined,
        folder: c.req.query("folder") || undefined,
        tag: c.req.query("tag") || undefined,
        starred: c.req.query("starred") === "true",
        includeArchived: c.req.query("include_archived") === "true",
      }),
    }),
  );
  app.get("/api/notes/folders", async (c) => c.json({ folders: await notes.listFolders(c.get("user")) }));
  app.post("/api/notes/folders", async (c) => {
    const body = await c.req.json();
    return c.json(await notes.createFolder(c.get("user"), String(body.path ?? "")));
  });
  app.get("/api/notes/resolve/:title", async (c) => {
    const found = await notes.resolveWikilink(c.get("user"), decodeURIComponent(c.req.param("title")));
    return c.json({ note: found });
  });
  app.post("/api/notes", async (c) => {
    const body = await c.req.json();
    return c.json({ note: await notes.saveNote(c.get("user"), body) });
  });
  app.get("/api/notes/:id/export", async (c) => c.json(await notes.exportMarkdown(c.get("user"), c.req.param("id"))));
  app.get("/api/notes/:id", async (c) => c.json(await notes.getNote(c.get("user"), c.req.param("id"))));
  app.patch("/api/notes/:id", async (c) => {
    const body = await c.req.json();
    return c.json({ note: await notes.updateNoteMeta(c.get("user"), c.req.param("id"), body) });
  });

  app.onError((error, c) => {
    const err = error as AppError;
    const status = err.status ?? 500;
    return c.json({ error: err.message || "服务器错误" }, status as 400);
  });

  return app;
}
