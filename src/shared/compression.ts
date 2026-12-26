const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const COMPRESS_THRESHOLD_BYTES = 256;

export interface CompressedPayload {
  originalBytes: number;
  compressedBytes: number;
  gzipBase64: string | null;
  plain: string;
  saved: boolean;
}

export function utf8Bytes(text: string): number {
  return encoder.encode(text).byteLength;
}

export async function gzipCompress(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([copyBytes(bytes)]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function gzipDecompress(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([copyBytes(bytes)]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function gzipCompressText(text: string): Promise<Uint8Array> {
  return gzipCompress(encoder.encode(text));
}

export async function gzipDecompressText(bytes: Uint8Array): Promise<string> {
  return decoder.decode(await gzipDecompress(bytes));
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function maybeCompressText(text: string): Promise<CompressedPayload> {
  const originalBytes = utf8Bytes(text);
  if (originalBytes < COMPRESS_THRESHOLD_BYTES) {
    return {
      originalBytes,
      compressedBytes: originalBytes,
      gzipBase64: null,
      plain: text,
      saved: false,
    };
  }

  const compressed = await gzipCompressText(text);
  if (compressed.byteLength >= originalBytes) {
    return {
      originalBytes,
      compressedBytes: originalBytes,
      gzipBase64: null,
      plain: text,
      saved: false,
    };
  }

  return {
    originalBytes,
    compressedBytes: compressed.byteLength,
    gzipBase64: bytesToBase64(compressed),
    plain: text,
    saved: true,
  };
}

export async function readCompressedText(plain: string, gzipBase64: string | null): Promise<string> {
  if (!gzipBase64) return plain;
  return gzipDecompressText(base64ToBytes(gzipBase64));
}

export function compressionStats(originalBytes: number, compressedBytes: number) {
  const savedBytes = Math.max(0, originalBytes - compressedBytes);
  const savedRatio = originalBytes === 0 ? 0 : savedBytes / originalBytes;
  return { originalBytes, compressedBytes, savedBytes, savedRatio };
}

function copyBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}
