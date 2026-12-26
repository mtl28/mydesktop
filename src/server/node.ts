import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { readFile } from "node:fs/promises";
import { getHostedApp } from "./runtime.js";

const app = await getHostedApp();

app.use("/*", serveStatic({ root: "./dist" }));
app.get("*", async (c) => {
  const html = await readFile("./dist/index.html", "utf8");
  return c.html(html);
});

const port = Number(process.env.PORT || 3000);
serve({ fetch: app.fetch, port, hostname: "0.0.0.0" }, (info) => {
  console.log(`athelenena demo listening on http://127.0.0.1:${info.port}`);
});
