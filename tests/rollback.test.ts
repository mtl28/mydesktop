import { describe, expect, it } from "vitest";
import { AgentHub } from "../src/worker/services";
import { MemoryStore } from "../src/worker/store/memory";
import type { UserRecord } from "../src/shared/types";

const user: UserRecord = { id: "user-rollback", email: "rb@example.com", displayName: "RB" };

describe("agent version rollback", () => {
  it("restores persona and skills from an earlier commit", async () => {
    const store = new MemoryStore();
    await store.ensureUser(user);
    const hub = new AgentHub(store);

    const created = await hub.pushAgent(user, {
      name: "客服机器人",
      slug: "support-bot",
      persona: "版本一：只回答产品问题。",
      skills: [{ name: "faq", description: "FAQ", instructions: "先查手册" }],
      message: "v1",
    });
    const firstCommit = created.currentCommitId!;

    await hub.pushAgent(user, {
      name: "客服机器人",
      slug: "support-bot",
      persona: "版本二：可以闲聊。",
      skills: [{ name: "chat", description: "闲聊", instructions: "轻松回复" }],
      message: "v2",
    });

    const before = await hub.getAgent(user, "support-bot");
    expect(before.persona).toContain("版本二");

    const rolled = await hub.rollback(user, "support-bot", firstCommit);
    expect(rolled.persona).toBe("版本一：只回答产品问题。");
    expect(rolled.skills[0]?.name).toBe("faq");

    const commits = await hub.listCommits(user, "support-bot");
    expect(commits.length).toBe(3);
    expect(commits[0]?.message).toContain("Rollback");
  });
});
