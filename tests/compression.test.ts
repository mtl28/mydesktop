import { describe, expect, it } from "vitest";
import {
  gzipCompressText,
  gzipDecompressText,
  maybeCompressText,
  readCompressedText,
  utf8Bytes,
} from "../src/shared/compression";

describe("gzip compression", () => {
  it("round-trips UTF-8 text including Chinese", async () => {
    const original = "跨平台 Agent 记忆与知识库。".repeat(40);
    const compressed = await gzipCompressText(original);
    const restored = await gzipDecompressText(compressed);
    expect(restored).toBe(original);
  });

  it("saves bytes for large repetitive payloads", async () => {
    const original = `${"persona and knowledge chunk\n".repeat(80)}项目决策：统一使用 athelenena 作为 Agent 仓库。`;
    const packed = await maybeCompressText(original);
    expect(packed.originalBytes).toBe(utf8Bytes(original));
    expect(packed.saved).toBe(true);
    expect(packed.compressedBytes).toBeLessThan(packed.originalBytes);
    expect(packed.gzipBase64).toBeTruthy();
    const restored = await readCompressedText("", packed.gzipBase64);
    expect(restored).toBe(original);
  });

  it("keeps small payloads uncompressed", async () => {
    const packed = await maybeCompressText("short");
    expect(packed.gzipBase64).toBeNull();
    expect(packed.compressedBytes).toBe(packed.originalBytes);
  });
});
