import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tscBin = require.resolve("typescript/bin/tsc");
const entryPoint = path.join(apiRoot, "dist", "api", "src", "main.js");

const initialBuild = spawnSync(
  process.execPath,
  [tscBin, "-p", "tsconfig.json"],
  { cwd: apiRoot, stdio: "inherit" },
);

if (initialBuild.status !== 0) {
  process.exit(initialBuild.status ?? 1);
}

const tscWatch = spawn(
  process.execPath,
  [tscBin, "-p", "tsconfig.json", "--watch", "--preserveWatchOutput"],
  { cwd: apiRoot, stdio: "inherit" },
);

const server = spawn(process.execPath, ["--watch", entryPoint], {
  cwd: apiRoot,
  stdio: "inherit",
});

function shutdown(code = 0) {
  if (!tscWatch.killed) tscWatch.kill();
  if (!server.killed) server.kill();
  process.exit(code);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

tscWatch.on("exit", (code) => {
  if (code && code !== 0) shutdown(code);
});

server.on("exit", (code) => {
  shutdown(code ?? 0);
});
