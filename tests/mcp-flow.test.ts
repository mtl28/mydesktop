import { describe, expect, it } from "vitest";
import { callTool, createTestApp, mcp } from "./helpers";

describe("MCP tool flow", () => {
  it("lists the required tools after initialize", async () => {
    const { app } = await createTestApp();
    const init = await mcp(app, "initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "vitest", version: "0.0.1" },
    });
    expect(init.json.result?.serverInfo?.name).toBe("athelenena");

    const listed = await mcp(app, "tools/list", {});
    const names = (listed.json.result?.tools ?? []).map((tool) => tool.name);
    expect(names).toEqual([
      "list_agents",
      "push_agent",
      "pull_agent",
      "commit_memory",
      "search_knowledge",
      "expand_detail",
      "archive_item",
      "summarize_agent",
      "save_note",
      "search_notes",
      "get_note",
    ]);
  });

  it("runs push -> commit_memory -> pull -> search -> expand -> archive -> summarize", async () => {
    const { app } = await createTestApp();
    const knowledgeBody = `产品手册：athelenena 支持跨平台同步。${"检索关键词 zebra-token 出现在知识库正文中。".repeat(12)}`;

    const pushed = await callTool(app, "push_agent", {
      name: "研究助理",
      slug: "research-aide",
      description: "负责文献整理",
      category: "研究",
      tags: ["research", "sync"],
      persona: "你是严谨的研究助理，先给结论再给依据。",
      skills: [{ name: "cite", description: "引用", instructions: "给出处" }],
      message: "initial commit",
    });
    expect(pushed.isError).toBe(false);
    expect((pushed.data as { slug: string }).slug).toBe("research-aide");

    const memory = await callTool(app, "commit_memory", {
      agent_slug: "research-aide",
      title: "项目决策",
      content: "决定采用 Cloudflare Workers + Supabase。关键词 zebra-token 也写入共享记忆。",
      scope: "shared",
      tags: ["decision"],
    });
    expect(memory.isError).toBe(false);
    const memoryId = (memory.data as { id: string }).id;

    const note = await app.request("/api/agents/research-aide/knowledge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "产品手册", content: knowledgeBody }),
    });
    const noteJson = (await note.json()) as { item: { id: string } };
    expect(note.status).toBe(200);

    const pulled = await callTool(app, "pull_agent", { slug: "research-aide", target_model: "claude" });
    expect(pulled.isError).toBe(false);
    const bundle = pulled.data as {
      formattedInstructions: string;
      memoryIndex: { id: string }[];
      knowledgeIndex: { id: string }[];
      targetModel: string;
    };
    expect(bundle.targetModel).toBe("claude");
    expect(bundle.formattedInstructions).toContain("<persona>");
    expect(bundle.memoryIndex.some((item) => item.id === memoryId)).toBe(true);
    expect(bundle.knowledgeIndex.some((item) => item.id === noteJson.item.id)).toBe(true);

    const searched = await callTool(app, "search_knowledge", { query: "zebra-token", agent_slug: "research-aide" });
    expect(searched.isError).toBe(false);
    const hits = (searched.data as { hits: { itemId: string }[] }).hits;
    expect(hits.length).toBeGreaterThan(0);

    const expanded = await callTool(app, "expand_detail", { kind: "knowledge", id: noteJson.item.id });
    expect((expanded.data as { content: string }).content).toContain("zebra-token");

    const archived = await callTool(app, "archive_item", { kind: "knowledge", id: noteJson.item.id, archived: true });
    expect(archived.isError).toBe(false);

    const hidden = await callTool(app, "search_knowledge", { query: "zebra-token", agent_slug: "research-aide" });
    const hiddenHits = (hidden.data as { hits: { kind: string; itemId: string }[] }).hits.filter((hit) => hit.kind === "knowledge");
    expect(hiddenHits.some((hit) => hit.itemId === noteJson.item.id)).toBe(false);

    const visible = await callTool(app, "search_knowledge", {
      query: "zebra-token",
      agent_slug: "research-aide",
      include_archived: true,
    });
    const visibleHits = (visible.data as { hits: { itemId: string }[] }).hits;
    expect(visibleHits.some((hit) => hit.itemId === noteJson.item.id)).toBe(true);

    const summary = await callTool(app, "summarize_agent", { agent_slug: "research-aide" });
    expect((summary.data as { summary: string }).summary).toContain("研究助理");

    const listed = await callTool(app, "list_agents", { category: "研究" });
    expect((listed.data as { slug: string }[]).some((agent) => agent.slug === "research-aide")).toBe(true);
  });
});
