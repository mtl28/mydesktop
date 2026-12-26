import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { readFile } from "node:fs/promises";
import { createApp } from "../worker/app";
import { ensureDemoStore } from "../worker/store/memory";
import { isSupabaseConfigured } from "../worker/auth";
import { SupabaseStore } from "../worker/store/supabase";
import type { EnvBindings } from "../shared/types";

const env: EnvBindings = {
  SUPABASE_URL: process.env.SUPABASE_URL,
  SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  EMBEDDING_MODEL: process.env.EMBEDDING_MODEL,
  PUBLIC_ORIGIN: process.env.PUBLIC_ORIGIN,
};

const store = isSupabaseConfigured(env) ? new SupabaseStore(env) : await ensureDemoStore();
const app = createApp(store, env);

app.use("/*", serveStatic({ root: "./dist" }));
app.get("*", async (c) => {
  const html = await readFile("./dist/index.html", "utf8");
  return c.html(html);
});

const port = Number(process.env.PORT || 3000);
serve({ fetch: app.fetch, port, hostname: "0.0.0.0" }, (info) => {
  console.log(`athelenena demo listening on http://127.0.0.1:${info.port}`);
});
