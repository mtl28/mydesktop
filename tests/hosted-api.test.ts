import { describe, expect, it } from "vitest";
import { GET as getConfig } from "../api/config";
import { GET as getMe } from "../api/me";
import { GET as getAgents } from "../api/agents";
import { POST as postMcp } from "../api/mcp";

describe("hosted API functions", () => {
  it("returns JSON config for the published demo", async () => {
    const response = await getConfig(new Request("https://athelenena.apps.grok.bot/api/config"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type") ?? "").toContain("application/json");
    const body = (await response.json()) as { demoMode: boolean };
    expect(body.demoMode).toBe(true);
  });

  it("returns the signed-in demo viewer and sample agent", async () => {
    const me = await getMe(new Request("https://athelenena.apps.grok.bot/api/me"));
    expect(me.status).toBe(200);
    const meJson = (await me.json()) as { user: { email: string } };
    expect(meJson.user.email).toBe("dev@example.com");

    const agents = await getAgents(new Request("https://athelenena.apps.grok.bot/api/agents"));
    const agentsJson = (await agents.json()) as { agents: { slug: string }[] };
    expect(agentsJson.agents.some((agent) => agent.slug === "research-aide")).toBe(true);
  });

  it("rejects MCP calls that have no API token", async () => {
    const response = await postMcp(
      new Request("https://athelenena.apps.grok.bot/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
      }),
    );
    expect(response.status).toBe(401);
  });
});
