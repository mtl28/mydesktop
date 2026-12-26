import type { IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";

const BLOCKED_HOSTS = new Set(["localhost", "metadata.google.internal", "metadata", "kubernetes", "kubernetes.default"]);

export async function assertSafeOutboundUrl(raw: string): Promise<URL> {
  const target = await resolveSafeTarget(raw);
  return target.url;
}

export async function safeFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const first = await resolveSafeTarget(input);
  const response = await connectToCheckedAddress(first, init);
  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get("location");
    if (!location) throw new Error("模型地址跳转无效");
    const next = await resolveSafeTarget(new URL(location, first.url).toString());
    return connectToCheckedAddress(next, init);
  }
  return response;
}

interface SafeTarget {
  url: URL;
  address: string;
}

async function resolveSafeTarget(raw: string): Promise<SafeTarget> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("模型地址无效");
  }

  if (url.protocol !== "https:") {
    throw new Error("模型地址必须使用 https");
  }
  if (url.username || url.password) {
    throw new Error("模型地址不能包含账号信息");
  }

  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host || BLOCKED_HOSTS.has(host) || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("模型地址不被允许");
  }
  if (isBlockedIp(host)) {
    throw new Error("模型地址不被允许");
  }

  const addresses = await resolveHost(host);
  if (!addresses.length || addresses.some(isBlockedIp)) {
    throw new Error("模型地址不被允许");
  }
  const address = addresses.find((item) => isIpv4(item)) ?? addresses[0];
  if (!address || isBlockedIp(address)) {
    throw new Error("模型地址不被允许");
  }
  return { url, address };
}

function connectToCheckedAddress(target: SafeTarget, init: RequestInit): Promise<Response> {
  const headers = headerRecord(init.headers);
  headers.host = target.url.host;
  const body = requestBody(init.body);

  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      {
        protocol: "https:",
        host: target.address,
        port: target.url.port ? Number(target.url.port) : 443,
        path: `${target.url.pathname}${target.url.search}`,
        method: init.method || "GET",
        headers,
        servername: target.url.hostname.replace(/^\[|\]$/g, ""),
        rejectUnauthorized: true,
      },
      (res) => {
        resolve(toWebResponse(res));
      },
    );
    req.on("error", reject);
    if (init.signal) {
      if (init.signal.aborted) {
        req.destroy();
        reject(init.signal.reason ?? new Error("请求已取消"));
        return;
      }
      init.signal.addEventListener(
        "abort",
        () => {
          req.destroy();
          reject(init.signal?.reason ?? new Error("请求已取消"));
        },
        { once: true },
      );
    }
    if (body) req.write(body);
    req.end();
  });
}

function toWebResponse(res: IncomingMessage): Response {
  const headers = new Headers();
  for (const [key, value] of Object.entries(res.headers)) {
    if (value === undefined) continue;
    if (key === "content-encoding" || key === "content-length") continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else {
      headers.set(key, value);
    }
  }

  const encoding = String(res.headers["content-encoding"] ?? "").toLowerCase();
  const decoded =
    encoding === "gzip" || encoding === "x-gzip"
      ? res.pipe(createGunzip())
      : encoding === "deflate"
        ? res.pipe(createInflate())
        : encoding === "br"
          ? res.pipe(createBrotliDecompress())
          : res;

  return new Response(Readable.toWeb(decoded) as ReadableStream, {
    status: res.statusCode ?? 502,
    statusText: res.statusMessage,
    headers,
  });
}

function headerRecord(headers: HeadersInit | undefined): Record<string, string> {
  const record: Record<string, string> = {};
  if (!headers) return record;
  const source = headers instanceof Headers ? headers.entries() : Array.isArray(headers) ? headers : Object.entries(headers);
  for (const [key, value] of source) {
    if (key.toLowerCase() === "host") continue;
    record[key] = String(value);
  }
  return record;
}

function requestBody(body: BodyInit | null | undefined): string | Uint8Array | undefined {
  if (body == null) return undefined;
  if (typeof body === "string") return body;
  if (body instanceof Uint8Array) return body;
  throw new Error("模型请求内容无效");
}

function isBlockedIp(value: string): boolean {
  const host = value.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "::1" || host === "0:0:0:0:0:0:0:1") return true;
  if (host.startsWith("fe80:") || host.startsWith("fc") || host.startsWith("fd")) return true;

  const mapped = host.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  const ipv4 = mapped?.[1] ?? (isIpv4(host) ? host : "");
  if (!ipv4) return false;
  const parts = ipv4.split(".").map(Number);
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127 || a === 255) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isIpv4(value: string): boolean {
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(value);
}

async function resolveHost(host: string): Promise<string[]> {
  if (isIpv4(host) || host.includes(":")) return [host];
  const found = new Set<string>();
  for (const type of ["A", "AAAA"]) {
    try {
      const response = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`, {
        headers: { Accept: "application/dns-json" },
      });
      if (!response.ok) continue;
      const json = (await response.json()) as { Answer?: { data?: string; type?: number }[] };
      for (const answer of json.Answer ?? []) {
        if (answer.data && (answer.type === 1 || answer.type === 28)) found.add(answer.data.replace(/\.$/, ""));
      }
    } catch {
      // Fall through to the other record type.
    }
  }
  return [...found];
}
