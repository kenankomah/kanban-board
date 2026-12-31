import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const isWin = process.platform === "win32";
const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const skipDb = process.argv.includes("--no-db");

if (!fs.existsSync(path.join(repoRoot, "api", ".env")) && !process.env.DATABASE_URL) {
  console.warn(
    "[dev:all] Warning: api/.env not found and DATABASE_URL is not set. Copy .env.example to api/.env if the API fails to connect.",
  );
}

if (!skipDb) {
  console.log("[dev:all] Starting PostgreSQL via docker compose...");
  const db = spawnSync("docker", ["compose", "up", "-d", "--wait"], {
    cwd: repoRoot,
    stdio: "inherit",
  });
  if (db.error || db.status !== 0) {
    console.error(
      "[dev:all] Failed to start PostgreSQL. Make sure Docker Desktop is running (or pass --no-db if using an external database).",
    );
    process.exit(db.status ?? 1);
  }
}

console.log("[dev:all] Starting NestJS API (127.0.0.1:4000) and Next.js UI (127.0.0.1:3000)...");

const children = [
  spawn(process.execPath, [path.join(repoRoot, "api", "scripts", "dev.mjs")], {
    cwd: path.join(repoRoot, "api"),
    stdio: "inherit",
  }),
  spawn(process.execPath, [path.join(repoRoot, "scripts", "dev-api.mjs")], {
    cwd: repoRoot,
    stdio: "inherit",
  }),
];

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.pid || child.killed) continue;
    if (isWin) {
      spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], {
        stdio: "ignore",
      });
    } else {
      child.kill("SIGTERM");
    }
  }
  process.exit(code);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

for (const child of children) {
  child.on("exit", (code) => {
    if (!shuttingDown) shutdown(code ?? 0);
  });
}
