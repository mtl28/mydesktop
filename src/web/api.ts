import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";

export interface AppConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  demoMode: boolean;
  publicOrigin: string;
}

let configPromise: Promise<AppConfig> | null = null;
let supabase: SupabaseClient | null = null;

export async function loadConfig(): Promise<AppConfig> {
  if (!configPromise) {
    configPromise = fetch("/api/config").then(async (res) => {
      const data = (await res.json()) as AppConfig;
      return {
        supabaseUrl: data.supabaseUrl || import.meta.env.VITE_SUPABASE_URL || "",
        supabaseAnonKey: data.supabaseAnonKey || import.meta.env.VITE_SUPABASE_ANON_KEY || "",
        demoMode: data.demoMode,
        publicOrigin: data.publicOrigin,
      };
    });
  }
  return configPromise;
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
