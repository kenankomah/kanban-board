import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const casesPath = path.join(rootDir, "evals", "cases.json");
const suite = JSON.parse(fs.readFileSync(casesPath, "utf8"));

const args = process.argv.slice(2);
const modeArg = args.find((a) => a.startsWith("--mode="))?.split("=")[1];
const mode = modeArg === "live" || args.includes("--live") ? "live" : "deterministic";
const maxSpendUsd = Number(process.env.EVAL_MAX_SPEND_USD ?? "1.00");

if (mode === "live") {
  if (!process.env.OPENAI_API_KEY) {
    console.error(
      "Live evaluation mode requires OPENAI_API_KEY to be set explicitly. Aborting before any paid API calls.",
    );
    process.exit(1);
  }
  if (!Number.isFinite(maxSpendUsd) || maxSpendUsd <= 0) {
    console.error("EVAL_MAX_SPEND_USD must be a positive number in live mode.");
    process.exit(1);
  }
}

const env = {
  ...process.env,
  EVAL_MODE: mode,
  EVAL_MAX_SPEND_USD: String(maxSpendUsd),
  AI_PROVIDER: mode === "live" ? "openai" : "stub",
};

console.log(
  `\nRunning AgentLane AI Kanban Evaluation Suite v${suite.suiteVersion} (${suite.cases.length} labelled cases)`,
);
console.log(
  `Mode: ${mode} | AI_PROVIDER: ${env.AI_PROVIDER} | Model: ${mode === "live" ? (process.env.OPENAI_MODEL ?? "gpt-4o-mini") : "stub-deterministic-v1"} | Retrieval: ${suite.retrievalVersion} | Spend Cap: $${maxSpendUsd.toFixed(2)} USD\n`,
);

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const result = spawnSync(
  npmCmd,
  [
    "--prefix",
    "api",
    "exec",
    "vitest",
    "--",
    "run",
    "test/evaluation-and-guardrails.integration.spec.ts",
  ],
  {
    cwd: rootDir,
    env,
    stdio: "inherit",
    shell: process.platform === "win32",
  },
);

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}
