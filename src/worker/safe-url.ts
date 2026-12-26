const BLOCKED_HOSTS = new Set(["localhost", "metadata.google.internal", "metadata", "kubernetes", "kubernetes.default"]);

export async function assertSafeOutboundUrl(raw: string): Promise<URL> {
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
  return url;
}

export async function safeFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await assertSafeOutboundUrl(input);
  const response = await fetch(input, { ...init, redirect: "manual" });
  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get("location");
    if (!location) throw new Error("模型地址跳转无效");
    const next = new URL(location, input).toString();
    await assertSafeOutboundUrl(next);
    return fetch(next, { ...init, redirect: "manual" });
  }
  return response;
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
