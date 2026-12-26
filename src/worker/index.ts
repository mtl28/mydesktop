import { createApp } from "./app.js";
import { isSupabaseConfigured } from "./auth.js";
import { ensureDemoStore } from "./store/memory.js";
import { SupabaseStore } from "./store/supabase.js";
import type { EnvBindings } from "../shared/types.js";

export default {
  async fetch(request: Request, env: EnvBindings, ctx: ExecutionContext): Promise<Response> {
    const store = isSupabaseConfigured(env) ? new SupabaseStore(env) : await ensureDemoStore();
    const app = createApp(store, env);
    return app.fetch(request, env, ctx);
  },
};
