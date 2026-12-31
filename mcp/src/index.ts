#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { KanbanApiClient } from "./api-client.js";
import { createKanbanMcpServer } from "./server.js";

function logStderr(message: string): void {
  process.stderr.write(`[agentlane-kanban-mcp] ${message}\n`);
}

async function main(): Promise<void> {
  const baseUrl = (
    process.env.KANBAN_API_URL || "http://127.0.0.1:4000"
  ).trim();
  const token = (process.env.KANBAN_AGENT_TOKEN || "").trim();

  if (!token) {
    logStderr(
      "Missing required environment variable KANBAN_AGENT_TOKEN. Mint a scoped token in the AgentLane workspace panel and pass it via env.",
    );
    process.exit(1);
  }

  const apiClient = new KanbanApiClient({ baseUrl, token });
  const server = createKanbanMcpServer(apiClient);
  const transport = new StdioServerTransport();

  await server.connect(transport);
  logStderr(`Connected over stdio -> API ${baseUrl}`);
}

main().catch((error) => {
  const detail = error instanceof Error ? error.stack || error.message : String(error);
  logStderr(`Fatal startup error: ${detail}`);
  process.exit(1);
});
