import { describe, expect, it } from "vitest";
import { assertSafeOutboundUrl, safeFetch } from "../src/worker/safe-url";

describe("outbound model URL checks", () => {
  it("rejects private, local, and non-https addresses", async () => {
    await expect(assertSafeOutboundUrl("http://api.openai.com/v1")).rejects.toThrow();
    await expect(assertSafeOutboundUrl("https://127.0.0.1/v1")).rejects.toThrow();
    await expect(assertSafeOutboundUrl("https://localhost/v1")).rejects.toThrow();
    await expect(assertSafeOutboundUrl("https://169.254.169.254/latest")).rejects.toThrow();
    await expect(assertSafeOutboundUrl("https://192.168.1.10/v1")).rejects.toThrow();
    await expect(assertSafeOutboundUrl("https://10.0.0.8/v1")).rejects.toThrow();
  });

  it("allows a public https model host", async () => {
    const url = await assertSafeOutboundUrl("https://api.openai.com/v1");
    expect(url.hostname).toBe("api.openai.com");
  });

  it("connects public model hosts through the checked address", async () => {
    const openai = await safeFetch("https://api.openai.com/v1/models");
    expect(openai.status).toBeGreaterThanOrEqual(400);
    expect(openai.status).toBeLessThan(500);

    const anthropic = await safeFetch("https://api.anthropic.com/v1/models");
    expect(anthropic.status).toBeGreaterThanOrEqual(400);
    expect(anthropic.status).toBeLessThan(500);

    const gemini = await safeFetch("https://generativelanguage.googleapis.com/v1beta/models");
    expect(gemini.status).toBeGreaterThanOrEqual(400);
    expect(gemini.status).toBeLessThan(500);
  });
});
