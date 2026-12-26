import { describe, expect, it } from "vitest";
import { assertSafeOutboundUrl } from "../src/worker/safe-url";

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
});
