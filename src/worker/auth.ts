import { createClient } from "@supabase/supabase-js";
import type { EnvBindings, UserRecord } from "../shared/types";
import { DEMO_USER, getDemoStore } from "./store/memory";
import type { DataStore } from "./store/types";
import { AppError, AgentHub } from "./services";

export function isSupabaseConfigured(env: EnvBindings): boolean {
  return Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
}

export async function resolveWebUser(request: Request, env: EnvBindings, store: DataStore): Promise<UserRecord> {
  const header = request.headers.get("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";

  if (!isSupabaseConfigured(env)) {
    await store.ensureUser(DEMO_USER);
    return DEMO_USER;
  }

  if (!token) throw new AppError("未登录", 401);
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) throw new AppError("Supabase Auth 未配置", 500);

  const client = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) throw new AppError("登录已失效", 401);
  const user: UserRecord = {
    id: data.user.id,
    email: data.user.email ?? "",
    displayName: (data.user.user_metadata?.display_name as string | undefined) ?? data.user.email ?? "用户",
  };
  await store.ensureUser(user);
  return user;
}

export async function resolveMcpUser(request: Request, hub: AgentHub, env: EnvBindings, store: DataStore): Promise<UserRecord> {
  const header = request.headers.get("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";

  if (token) {
    return hub.authenticateApiToken(token);
  }

  if (!isSupabaseConfigured(env)) {
    await store.ensureUser(DEMO_USER);
    const demoHeader = request.headers.get("X-Mydesktop-Demo");
    if (demoHeader === "1" || !token) {
      // Local demo: allow unauthenticated MCP so first-run clients can connect.
      return DEMO_USER;
    }
  }

  throw new AppError("MCP 需要 Authorization: Bearer <API Token>", 401);
}

export function demoStoreIfNeeded() {
  return getDemoStore();
}
