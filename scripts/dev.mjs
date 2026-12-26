import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

if (!existsSync("dist/index.html")) {
  const build = spawn("npx", ["vite", "build"], { stdio: "inherit" });
  const code = await new Promise((resolve) => build.on("exit", resolve));
  if (code) process.exit(code ?? 1);
}

const children = [];

function run(command, args) {
  const child = spawn(command, args, { stdio: "inherit", shell: false });
  children.push(child);
  child.on("exit", (code) => {
    if (code && code !== 0) process.exitCode = code;
    shutdown();
  });
  return child;
}

function shutdown() {
  for (const child of children) {
    if (!child.killed) child.kill("SIGTERM");
  }
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

run("npx", ["wrangler", "dev", "--port", "8787", "--ip", "127.0.0.1"]);
run("npx", ["vite", "--host", "127.0.0.1", "--port", "5173"]);
