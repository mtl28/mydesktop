import { describe, expect, it } from "vitest";
import { callTool, createTestApp } from "./helpers";

const sample = {
  name: "文献校对员",
  slug: "citation-checker",
  description: "核对引用并保留原文措辞",
  category: "研究",
  tags: ["citation", "fidelity"],
  persona: "你是文献校对员。只根据给定材料回答，并保留原始术语。",
  skills: [{ name: "verify", description: "核对出处", instructions: "给出标题、年份和可核对的句子。" }],
  source_platform: "grok",
  source_model: "grok-4",
  source_agent_id: "bot-citation-1",
  shared_memories: [{ title: "引用约定", content: "统一使用 APA 第七版。", tags: ["style"] }],
  knowledge: [{ title: "样例论文", content: "Attention Is All You Need, 2017.", tags: ["paper"] }],
  limits: ["源平台的内部工具状态无法导出。"],
  message: "push canonical bot",
};

describe("canonical snapshot round trip", () => {
  it("keeps the pushed snapshot identical across target models", async () => {
    const { app } = await createTestApp();
    const pushed = await callTool(app, "push_agent", sample);
    expect(pushed.isError).toBe(false);

    await callTool(app, "commit_memory", {
      agent_slug: "citation-checker",
      title: "私人偏好",
      content: "用户喜欢先看结论。",
      scope: "private",
    });

    const claude = await callTool(app, "pull_agent", { slug: "citation-checker", target_model: "claude" });
    const gpt = await callTool(app, "pull_agent", { slug: "citation-checker", target_model: "gpt" });
    const gemini = await callTool(app, "pull_agent", { slug: "citation-checker", target_model: "gemini" });
    const cursor = await callTool(app, "pull_agent", { slug: "citation-checker", target_model: "cursor" });

    const claudeBundle = claude.data as PullView;
    const gptBundle = gpt.data as PullView;
    expect(claude.isError).toBe(false);
    expect(gpt.isError).toBe(false);
    expect(JSON.stringify(claudeBundle.canonical)).toBe(JSON.stringify(gptBundle.canonical));
    expect(JSON.stringify(claudeBundle.canonical)).toBe(JSON.stringify((gemini.data as PullView).canonical));
    expect(JSON.stringify(claudeBundle.canonical)).toBe(JSON.stringify((cursor.data as PullView).canonical));

    expect(claudeBundle.canonical.name).toBe(sample.name);
    expect(claudeBundle.canonical.persona).toBe(sample.persona);
    expect(claudeBundle.canonical.skills).toEqual(sample.skills);
    expect(claudeBundle.canonical.sourcePlatform).toBe("grok");
    expect(claudeBundle.canonical.sourceAgentId).toBe("bot-citation-1");
    expect(claudeBundle.canonical.sharedMemories[0]?.content).toBe("统一使用 APA 第七版。");
    expect(claudeBundle.canonical.knowledge[0]?.content).toContain("Attention Is All You Need");
    expect(JSON.stringify(claudeBundle.canonical)).not.toContain("用户喜欢先看结论");
    expect(claudeBundle.adaptation.formattedInstructions).toContain("<persona>");
    expect(gptBundle.adaptation.formattedInstructions).toContain("## Persona");
    expect(claudeBundle.adaptation.formattedInstructions).not.toBe(gptBundle.adaptation.formattedInstructions);

    const exported = await app.request("/api/agents/citation-checker/export");
    const exportJson = (await exported.json()) as { canonical: PullView["canonical"] };
    expect(JSON.stringify(exportJson.canonical)).toBe(JSON.stringify(claudeBundle.canonical));
  });

  it("rejects secret fields on push", async () => {
    const { app } = await createTestApp();
    const pushed = await callTool(app, "push_agent", {
      name: "secret-bot",
      api_key: "should-not-store",
    });
    expect(pushed.isError).toBe(true);
  });
});

interface PullView {
  canonical: {
    name: string;
    persona: string;
    skills: unknown;
    sourcePlatform: string;
    sourceAgentId: string;
    sharedMemories: { content: string }[];
    knowledge: { content: string }[];
  };
  adaptation: { formattedInstructions: string };
}
