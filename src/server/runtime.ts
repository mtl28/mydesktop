import { createApp } from "../worker/app.js";
import { isSupabaseConfigured } from "../worker/auth.js";
import { ensureDemoStore } from "../worker/store/memory.js";
import { SupabaseStore } from "../worker/store/supabase.js";
import type { EnvBindings } from "../shared/types.js";

let appPromise: Promise<ReturnType<typeof createApp>> | null = null;

export function readEnv(): EnvBindings {
  return {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    EMBEDDING_MODEL: process.env.EMBEDDING_MODEL,
    PUBLIC_ORIGIN: process.env.PUBLIC_ORIGIN,
  };
}

export async function getHostedApp() {
  if (!appPromise) {
    appPromise = (async () => {
      const env = readEnv();
      const store = isSupabaseConfigured(env) ? new SupabaseStore(env) : await ensureDemoStore();
      return createApp(store, env);
    })();
  }
  return appPromise;
}

export async function handleHostedRequest(request: Request): Promise<Response> {
  try {
    const app = await getHostedApp();
    return app.fetch(normalizeHostedRequest(request));
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "服务器错误" },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}

function normalizeHostedRequest(request: Request): Request {
  const url = new URL(request.url);
  if (url.pathname === "/api/mcp" || url.pathname.startsWith("/api/mcp/")) {
    url.pathname = url.pathname.replace(/^\/api\/mcp/, "/mcp") || "/mcp";
    return new Request(url, request);
  }
  if (url.pathname !== "/mcp" && !url.pathname.startsWith("/mcp/") && !url.pathname.startsWith("/api/") && url.pathname !== "/api") {
    url.pathname = `/api${url.pathname.startsWith("/") ? url.pathname : `/${url.pathname}`}`;
    return new Request(url, request);
  }
  return request;
}
