import { describe, expect, it } from "vitest";
import { AgentHub } from "../src/worker/services";
import { MemoryStore } from "../src/worker/store/memory";
import type { UserRecord } from "../src/shared/types";

const owner: UserRecord = { id: "user-owner", email: "owner@example.com", displayName: "Owner" };
const other: UserRecord = { id: "user-other", email: "other@example.com", displayName: "Other" };

describe("shared vs private memory isolation", () => {
  it("excludes private memories from export and fork", async () => {
    const store = new MemoryStore();
    await store.ensureUser(owner);
    await store.ensureUser(other);
    const hub = new AgentHub(store);

    await hub.pushAgent(owner, {
      name: "写作助手",
      slug: "writer",
      visibility: "shared",
      persona: "你是写作助手",
      message: "init",
    });
    await hub.commitMemory(owner, {
      agentSlug: "writer",
      title: "公开风格",
      content: "对外统一使用简洁中文。",
      scope: "shared",
    });
    await hub.commitMemory(owner, {
      agentSlug: "writer",
      title: "私人偏好",
      content: "不要把我的私人邮箱写进任何导出。",
      scope: "private",
    });

    const exported = await hub.exportAgent(owner, "writer");
    expect(exported.memories).toHaveLength(1);
    expect(exported.memories[0]?.scope).toBe("shared");
    expect(JSON.stringify(exported)).not.toContain("私人邮箱");

    const pulled = await hub.pullAgent(owner, "writer", "gpt");
    expect(pulled.memoryIndex.some((item) => item.scope === "private")).toBe(true);
    expect(pulled.formattedInstructions).toContain("# Agent:");

    const forked = await hub.forkAgent(other, "writer");
    const forkedMemories = await hub.listMemories(other, forked.slug, true);
    expect(forkedMemories.every((item) => item.scope === "shared")).toBe(true);
    expect(forkedMemories.some((item) => item.content.includes("简洁中文"))).toBe(true);
    expect(forkedMemories.some((item) => item.content.includes("私人邮箱"))).toBe(false);
  });
});
