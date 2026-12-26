import { createClient } from "@supabase/supabase-js";
import { getIdentity, type VerifiedIdentity } from "../../cursor/identity.js";
import type { EnvBindings, UserRecord } from "../shared/types.js";
import { seedDemoUser } from "./store/memory.js";
import type { DataStore } from "./store/types.js";
import { AppError, AgentHub } from "./services.js";

export function isSupabaseConfigured(env: EnvBindings): boolean {
  return Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
}

export async function resolveWebUser(request: Request, env: EnvBindings, store: DataStore): Promise<UserRecord> {
  if (isSupabaseConfigured(env)) {
    return resolveSupabaseUser(request, env, store);
  }
  return resolveIdentityUser(request, store);
}

export async function resolveMcpUser(request: Request, hub: AgentHub, env: EnvBindings, store: DataStore): Promise<UserRecord> {
  const header = request.headers.get("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) throw new AppError("MCP 需要 Authorization: Bearer <API Token>", 401);
  const user = await hub.authenticateApiToken(token);
  if (!isSupabaseConfigured(env)) await seedDemoUser(store, user);
  return user;
}

async function resolveSupabaseUser(request: Request, env: EnvBindings, store: DataStore): Promise<UserRecord> {
  const header = request.headers.get("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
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

async function resolveIdentityUser(request: Request, store: DataStore): Promise<UserRecord> {
  const identity = await getIdentity(request);
  if (!identity.verified) throw new AppError("未登录", 401);
  if (identity.simulated && !simulatedIdentityAllowed()) throw new AppError("未登录", 401);
  const user = userFromIdentity(identity);
  await store.ensureUser(user);
  await seedDemoUser(store, user);
  return user;
}

function userFromIdentity(identity: VerifiedIdentity): UserRecord {
  const displayName = identity.name.trim() || identity.email.trim() || "演示用户";
  return {
    id: identity.sub,
    email: identity.email,
    displayName,
  };
}

function simulatedIdentityAllowed(): boolean {
  if (typeof process === "undefined") return false;
  return (process.env.NODE_ENV ?? "").trim() !== "production";
}
