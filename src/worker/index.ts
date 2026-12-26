import { createApp } from "./app";
import { isSupabaseConfigured } from "./auth";
import { ensureDemoStore } from "./store/memory";
import { SupabaseStore } from "./store/supabase";
import type { EnvBindings } from "../shared/types";

export default {
  async fetch(request: Request, env: EnvBindings, ctx: ExecutionContext): Promise<Response> {
    const store = isSupabaseConfigured(env) ? new SupabaseStore(env) : await ensureDemoStore();
    const app = createApp(store, env);
    return app.fetch(request, env, ctx);
  },
};
