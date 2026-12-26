import { createApp } from "../worker/app";
import { isSupabaseConfigured } from "../worker/auth";
import { ensureDemoStore } from "../worker/store/memory";
import { SupabaseStore } from "../worker/store/supabase";
import type { EnvBindings } from "../shared/types";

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
  const app = await getHostedApp();
  return app.fetch(normalizeHostedRequest(request));
}

function normalizeHostedRequest(request: Request): Request {
  const url = new URL(request.url);
  if (url.pathname === "/api/mcp" || url.pathname.startsWith("/api/mcp/")) {
    url.pathname = url.pathname.replace(/^\/api\/mcp/, "/mcp") || "/mcp";
    return new Request(url, request);
  }
  return request;
}
