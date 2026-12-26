import { describe, expect, it } from "vitest";
import { assembleChatContext } from "../src/worker/chat-context";
import { ChatWorkbench } from "../src/worker/chat";
import { AgentHub } from "../src/worker/services";
import { MemoryStore } from "../src/worker/store/memory";
import type { UserRecord } from "../src/shared/types";
import { createTestApp } from "./helpers";

const user: UserRecord = { id: "user-chat", email: "chat@example.com", displayName: "Chat" };

describe("BYOK providers and chat workbench", () => {
  it("masks API keys in provider list/save responses", async () => {
    const { app } = await createTestApp();
    const saved = await app.request("/api/providers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        preset: "openai",
        displayName: "My OpenAI",
        baseUrl: "https://api.openai.com/v1",
        apiKey: "sk-live-secret-key-1234",
        modelId: "gpt-4.1-mini",
      }),
    });
    const savedJson = (await saved.json()) as { provider: { apiKeyMasked: string; apiKey?: string } };
    expect(saved.status).toBe(200);
    expect(savedJson.provider.apiKeyMasked).toBe("sk-****1234");
    expect(JSON.stringify(savedJson)).not.toContain("sk-live-secret-key-1234");
    expect(savedJson.provider.apiKey).toBeUndefined();

    const listed = await app.request("/api/providers");
    const listedJson = (await listed.json()) as { providers: { apiKeyMasked: string; isDemo: boolean }[] };
    expect(listedJson.providers.some((item) => item.isDemo)).toBe(true);
    expect(JSON.stringify(listedJson)).not.toContain("sk-live-secret-key-1234");
    expect(listedJson.providers.some((item) => item.apiKeyMasked === "sk-****1234")).toBe(true);
  });

  it("assembles agent persona, memories, and knowledge while excluding archived items", async () => {
    const store = new MemoryStore();
    await store.ensureUser(user);
    const hub = new AgentHub(store);
    await hub.pushAgent(user, {
      name: "研究助理",
      slug: "research-aide",
      persona: "你是严谨的研究助理。",
      skills: [{ name: "cite", description: "引用", instructions: "给出处" }],
      message: "init",
    });
    await hub.commitMemory(user, {
      agentSlug: "research-aide",
      title: "共享决策",
      content: "采用 Cloudflare Workers。关键词 alpha-memory。",
      scope: "shared",
    });
    await hub.commitMemory(user, {
      agentSlug: "research-aide",
      title: "私有偏好",
      content: "私人笔记 beta-private。",
      scope: "private",
    });
    const archived = await hub.commitMemory(user, {
      agentSlug: "research-aide",
      title: "过期记忆",
      content: "这条不该进入上下文 gamma-archived。",
      scope: "shared",
    });
    await hub.archiveItem(user, "memory", archived.id, true);
    await hub.addKnowledgeNote(user, {
      agentSlug: "research-aide",
      title: "手册",
      content: "知识库条目 delta-knowledge 说明如何同步 Agent。",
    });

    const agent = await hub.getAgent(user, "research-aide");
    const context = await assembleChatContext({
      store,
      user,
      agent,
      query: "alpha-memory delta-knowledge",
      preset: "anthropic",
    });
    expect(context.targetModel).toBe("claude");
    expect(context.systemPrompt).toContain("<persona>");
    expect(context.systemPrompt).toContain("严谨的研究助理");
    expect(context.systemPrompt).toContain("alpha-memory");
    expect(context.systemPrompt).toContain("beta-private");
    expect(context.systemPrompt).toContain("delta-knowledge");
    expect(context.systemPrompt).not.toContain("gamma-archived");
  });

  it("switches models mid-session and archives chats with compression", async () => {
    const store = new MemoryStore();
    await store.ensureUser(user);
    const hub = new AgentHub(store);
    const chat = new ChatWorkbench(store, hub);
    await hub.pushAgent(user, {
      name: "写作助手",
      slug: "writer",
      persona: "你是简洁的中文写作助手。",
      message: "init",
    });
    const provider = await chat.saveProvider(user, {
      preset: "deepseek",
      displayName: "DeepSeek",
      apiKey: "ds-secret-key-9999",
      modelId: "deepseek-chat",
    });

    const session = await chat.createSession(user, { agentSlug: "writer", providerId: "demo" });
    const first = await chat.sendMessage(user, session.id, { content: "请用一句话介绍你自己", providerId: "demo" });
    expect(first.stream).toBe(false);
    if (first.stream) throw new Error("expected non-stream");
    expect(first.assistantMessage.content).toContain("Demo");
    expect(first.assistantMessage.modelId).toBe("demo-mock");
    expect(first.context.systemPrompt).toContain("写作助手");

    const switched = await chat.updateSession(user, session.id, { providerId: provider.id });
    expect(switched.providerId).toBe(provider.id);
    expect(switched.modelId).toBe("deepseek-chat");

    const listed = await chat.listProviders(user);
    expect(listed.find((item) => item.id === provider.id)?.apiKeyMasked).toBe("ds-****9999");

    const long = `${"归档压缩测试内容。".repeat(40)} keep-this-transcript`;
    await chat.sendMessage(user, session.id, { content: long, providerId: "demo" });
    const archived = await chat.archiveSession(user, session.id, true);
    expect(archived.isArchived).toBe(true);
    expect(archived.originalBytes).toBeGreaterThan(archived.compressedBytes);
    expect(archived.transcriptGz).toBeTruthy();

    const loaded = await chat.getSession(user, session.id);
    expect(loaded.messages.some((item) => item.content.includes("keep-this-transcript"))).toBe(true);

    await chat.archiveSession(user, session.id, false);
    const memory = await chat.saveMessageToMemory(user, session.id, {
      messageId: first.assistantMessage.id,
      scope: "private",
    });
    expect(memory.scope).toBe("private");
    const handoff = await chat.updateHandoffFromChat(user, session.id);
    expect(handoff.summary).toContain("最近对话要点");
  });
});
