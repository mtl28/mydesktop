import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";

export interface AppConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  demoMode: boolean;
  publicOrigin: string;
}

const STARTUP_TIMEOUT_MS = 12000;

let configPromise: Promise<AppConfig> | null = null;
let supabase: SupabaseClient | null = null;

export async function loadConfig(): Promise<AppConfig> {
  if (!configPromise) {
    configPromise = fetchConfig().catch((error) => {
      configPromise = null;
      throw error;
    });
  }
  return configPromise;
}

export function resetConfigCache() {
  configPromise = null;
  supabase = null;
}

async function fetchConfig(): Promise<AppConfig> {
  const response = await fetchWithTimeout("/api/config");
  const data = await readJsonObject(response, "配置接口");
  if (!response.ok) {
    throw new Error(typeof data.error === "string" ? data.error : `配置加载失败 (${response.status})`);
  }
  const supabaseUrl = stringField(data.supabaseUrl) || import.meta.env.VITE_SUPABASE_URL || "";
  const supabaseAnonKey = stringField(data.supabaseAnonKey) || import.meta.env.VITE_SUPABASE_ANON_KEY || "";
  return {
    supabaseUrl,
    supabaseAnonKey,
    demoMode: typeof data.demoMode === "boolean" ? data.demoMode : !(supabaseUrl && supabaseAnonKey),
    publicOrigin: stringField(data.publicOrigin),
  };
}

export async function fetchCurrentUser(): Promise<boolean> {
  const response = await fetchWithTimeout("/api/me");
  if (response.status === 401 || response.status === 403) return false;
  const data = await readJsonObject(response, "登录状态");
  if (!response.ok) {
    throw new Error(typeof data.error === "string" ? data.error : `登录状态检查失败 (${response.status})`);
  }
  return Boolean(data.user);
}

export async function getSupabase(): Promise<SupabaseClient | null> {
  const config = await loadConfig();
  if (config.demoMode || !config.supabaseUrl || !config.supabaseAnonKey) return null;
  if (!supabase) {
    supabase = createClient(config.supabaseUrl, config.supabaseAnonKey);
  }
  return supabase;
}

export async function getAccessToken(): Promise<string | null> {
  const client = await getSupabase();
  if (!client) return "demo";
  const { data } = await client.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getAccessToken();
  const headers = new Headers(init.headers);
  if (token && token !== "demo") headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(path, { ...init, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((data as { error?: string }).error || `请求失败 (${response.status})`);
  }
  return data as T;
}

export async function signIn(email: string, password: string) {
  const client = await getSupabase();
  if (!client) return;
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
}

export async function signUp(email: string, password: string) {
  const client = await getSupabase();
  if (!client) return;
  const { error } = await client.auth.signUp({ email, password });
  if (error) throw error;
}

export async function signOut() {
  const client = await getSupabase();
  if (client) await client.auth.signOut();
}

export async function currentSession(): Promise<Session | null> {
  const client = await getSupabase();
  if (!client) return { access_token: "demo" } as Session;
  const { data } = await client.auth.getSession();
  return data.session;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function fetchWithTimeout(path: string): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), STARTUP_TIMEOUT_MS);
  try {
    return await fetch(path, { credentials: "same-origin", signal: controller.signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error("启动请求超时");
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function readJsonObject(response: Response, label: string): Promise<Record<string, unknown>> {
  const contentType = response.headers.get("content-type") ?? "";
  const text = await response.text();
  if (!contentType.includes("application/json")) {
    throw new Error(`${label}没有返回 JSON`);
  }
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new Error(`${label}返回了无效数据`);
    }
    return value as Record<string, unknown>;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith(label)) throw error;
    throw new Error(`${label}没有返回 JSON`);
  }
}

function stringField(value: unknown): string {
  return typeof value === "string" ? value : "";
}
