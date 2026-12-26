import { afterEach, describe, expect, it } from "vitest";
import { createTestApp, mcpToken } from "./helpers";

const originalAppId = process.env.CURSOR_APP_ID;
const originalNodeEnv = process.env.NODE_ENV;

afterEach(() => {
  restoreEnv("CURSOR_APP_ID", originalAppId);
  restoreEnv("NODE_ENV", originalNodeEnv);
});

describe("authentication", () => {
  it("sends a browser visit to the MCP page instead of the protocol endpoint", async () => {
    const { app } = await createTestApp();
    const response = await app.request("/mcp", {
      method: "GET",
      headers: { Accept: "text/html" },
      redirect: "manual",
    });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/connect");
  });

  it("rejects MCP requests that have no API token", async () => {
    const { app } = await createTestApp();
    const response = await app.request("/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    expect(response.status).toBe(401);
  });

  it("accepts MCP requests that present a signed-in user's token", async () => {
    const { app } = await createTestApp();
    const token = await mcpToken(app);
    const response = await app.request("/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    expect(response.status).toBe(200);
  });

  it("scopes demo API data to the signed-in viewer", async () => {
    const { app } = await createTestApp();
    const me = await app.request("/api/me");
    const meJson = (await me.json()) as { user: { id: string; email: string } };
    expect(me.status).toBe(200);
    expect(meJson.user.email).toBe("dev@example.com");
    expect(meJson.user.id.length).toBeGreaterThan(0);

    const agents = await app.request("/api/agents");
    const agentsJson = (await agents.json()) as { agents: { slug: string }[] };
    expect(agentsJson.agents.some((agent) => agent.slug === "research-aide")).toBe(true);
  });

  it("rejects demo API requests when the published app has no verified viewer", async () => {
    process.env.CURSOR_APP_ID = "published-app";
    process.env.NODE_ENV = "production";
    const { app } = await createTestApp();
    const response = await app.request("/api/agents");
    expect(response.status).toBe(401);
  });
});

function restoreEnv(name: "CURSOR_APP_ID" | "NODE_ENV", value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
