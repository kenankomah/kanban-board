import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const nextBin = require.resolve("next/dist/bin/next");

const userArgs = process.argv.slice(2);
const hasHost = userArgs.some(
  (arg) =>
    arg === "-H" ||
    arg === "--hostname" ||
    arg.startsWith("--hostname="),
);
const hasPort = userArgs.some(
  (arg) => arg === "-p" || arg === "--port" || arg.startsWith("--port="),
);

const args = [nextBin, "dev"];
if (!hasHost) args.push("--hostname", "127.0.0.1");
if (!hasPort) args.push("--port", "3000");
args.push(...userArgs);

const apiUrl =
  process.env.NEXT_PUBLIC_API_URL?.trim() ||
  process.env.KANBAN_API_URL?.trim() ||
  "http://127.0.0.1:4000";

const child = spawn(process.execPath, args, {
  stdio: "inherit",
  env: {
    ...process.env,
    NEXT_PUBLIC_API_URL: apiUrl,
    KANBAN_API_URL: apiUrl,
  },
});

const forward = (signal) => {
  if (!child.killed) child.kill(signal);
};

process.on("SIGINT", () => forward("SIGINT"));
process.on("SIGTERM", () => forward("SIGTERM"));

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
