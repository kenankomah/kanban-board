import crypto from "node:crypto";
import net from "node:net";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..", "..");
const mcpEntry = path.resolve(repoRoot, "mcp", "dist", "index.js");
const apiEntry = path.resolve(repoRoot, "api", "dist", "api", "src", "main.js");

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        reject(new Error("Could not allocate free port"));
        return;
      }
      const { port } = addr;
      server.close(() => resolve(port));
    });
  });
}

async function waitForHealth(baseUrl: string, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/health`);
      if (res.ok) return;
    } catch {
      // keep polling
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`API server at ${baseUrl} did not become healthy in time.`);
}

async function apiJson<T>(
  baseUrl: string,
  pathStr: string,
  init: RequestInit & { cookie?: string; token?: string } = {},
): Promise<{ status: number; body: T; setCookie?: string }> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(init.body ? { "Content-Type": "application/json" } : {}),
    ...(init.cookie ? { Cookie: init.cookie } : {}),
    ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
  };
  const res = await fetch(`${baseUrl}${pathStr}`, {
    ...init,
    headers,
  });
  const text = await res.text();
  const body = text ? (JSON.parse(text) as T) : (undefined as T);
  const setCookie = res.headers.get("set-cookie") ?? undefined;
  return { status: res.status, body, setCookie };
}

function parseToolJson<T>(result: {
  isError?: unknown;
  content: Array<{ type: string; text?: string }>;
}): T {
  const first = result.content.find((item) => item.type === "text");
  if (!first || typeof first.text !== "string") {
    throw new Error(`Unexpected MCP tool response: ${JSON.stringify(result)}`);
  }
  return JSON.parse(first.text) as T;
}

async function connectMcpClient(baseUrl: string, token: string): Promise<{
  client: Client;
  transport: StdioClientTransport;
}> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [mcpEntry],
    env: {
      ...process.env,
      KANBAN_API_URL: baseUrl,
      KANBAN_AGENT_TOKEN: token,
    },
    stderr: "pipe",
  });
  const client = new Client({
    name: "mcp-integration-test-client",
    version: "0.1.0",
  });
  await client.connect(transport);
  return { client, transport };
}

describe("Phase 4 Standard MCP stdio server end-to-end (no browser)", () => {
  let apiProc: ChildProcess | null = null;
  let apiBaseUrl = "";
  let sessionCookie = "";
  let workspaceId = "";
  let boardId = "";
  let todoColId = "";
  let doneColId = "";
  let fullToken = "";
  let fullTokenId = "";
  let readOnlyToken = "";

  beforeAll(async () => {
    const port = await getFreePort();
    apiBaseUrl = `http://127.0.0.1:${port}`;

    apiProc = spawn(process.execPath, [apiEntry], {
      cwd: path.resolve(repoRoot, "api"),
      env: {
        ...process.env,
        API_HOST: "127.0.0.1",
        API_PORT: String(port),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    await waitForHealth(apiBaseUrl);

    const runId = crypto.randomUUID().slice(0, 8);
    const registerRes = await apiJson<{
      user: { id: string };
      workspaces: Array<{ id: string }>;
    }>(apiBaseUrl, "/auth/register", {
      method: "POST",
      body: JSON.stringify({
        email: `mcp-e2e-${runId}@test.local`,
        name: "MCP E2E Owner",
        password: "strong-password-123",
      }),
    });
    expect(registerRes.status).toBe(201);
    sessionCookie = (registerRes.setCookie ?? "").split(";")[0];
    workspaceId = registerRes.body.workspaces[0].id;

    // Create a board with Todo, Doing, Review, Done
    const boardRes = await apiJson<{
      id: string;
      columns: Array<{ id: string; name: string; category: string }>;
    }>(apiBaseUrl, "/boards", {
      method: "POST",
      cookie: sessionCookie,
      body: JSON.stringify({
        workspaceId,
        name: "MCP Autonomous Board",
        columns: [
          { name: "Todo" },
          { name: "Doing" },
          { name: "Review" },
          { name: "Done" },
        ],
      }),
    });
    expect(boardRes.status).toBe(201);
    boardId = boardRes.body.id;
    todoColId = boardRes.body.columns.find((c) => c.category === "todo")!.id;
    doneColId = boardRes.body.columns.find((c) => c.category === "done")!.id;

    // Mint full coding-agent token and read-only token
    const fullTokRes = await apiJson<{
      token: string;
      agentToken: { id: string };
    }>(apiBaseUrl, `/workspaces/${workspaceId}/agent-tokens`, {
      method: "POST",
      cookie: sessionCookie,
      body: JSON.stringify({
        name: "Autonomous Coder",
        scopes: [
          "board:read",
          "task:read",
          "task:claim",
          "task:comment",
          "task:submit_review",
          "task:write",
        ],
        expiresInDays: 7,
      }),
    });
    expect(fullTokRes.status).toBe(201);
    fullToken = fullTokRes.body.token;
    fullTokenId = fullTokRes.body.agentToken.id;

    const roTokRes = await apiJson<{ token: string }>(
      apiBaseUrl,
      `/workspaces/${workspaceId}/agent-tokens`,
      {
        method: "POST",
        cookie: sessionCookie,
        body: JSON.stringify({
          name: "Read-Only Inspector",
          scopes: ["board:read", "task:read"],
          expiresInDays: 7,
        }),
      },
    );
    expect(roTokRes.status).toBe(201);
    readOnlyToken = roTokRes.body.token;
  });

  afterAll(async () => {
    if (boardId && sessionCookie) {
      await apiJson(apiBaseUrl, `/boards/${boardId}`, {
        method: "DELETE",
        cookie: sessionCookie,
      }).catch(() => {});
    }
    if (apiProc && !apiProc.killed) {
      apiProc.kill("SIGTERM");
    }
  });

  test("exposes all 11 tools, completes autonomous agent workflow over stdio, enforces human-review boundary, and handles racing claims", async () => {
    const connA = await connectMcpClient(apiBaseUrl, fullToken);
    const connB = await connectMcpClient(apiBaseUrl, fullToken);

    try {
      // 1. Verify all 12 tools are registered (11 Phase 4 + Phase 6 search_project_knowledge)
      const toolList = await connA.client.listTools();
      const toolNames = toolList.tools.map((t) => t.name).sort();
      expect(toolNames).toEqual([
        "add_comment",
        "claim_task",
        "create_task",
        "get_board",
        "get_next_task",
        "get_task",
        "get_task_dependencies",
        "list_boards",
        "move_task",
        "search_project_knowledge",
        "submit_for_review",
        "update_task",
      ]);

      // 2. list_boards & get_board
      const listResult = await connA.client.callTool({
        name: "list_boards",
        arguments: {},
      });
      expect(listResult.isError).toBeFalsy();
      const listed = parseToolJson<{
        boards: Array<{ id: string; name: string }>;
      }>(listResult as never);
      expect(listed.boards.some((b) => b.id === boardId)).toBe(true);

      const boardResult = await connA.client.callTool({
        name: "get_board",
        arguments: { boardId },
      });
      expect(boardResult.isError).toBeFalsy();

      // 3. create_task (two cards: medium + urgent)
      const createMed = await connA.client.callTool({
        name: "create_task",
        arguments: {
          boardId,
          columnId: todoColId,
          title: "Medium backlog item",
          priority: "medium",
          acceptanceCriteria: ["Medium criteria met"],
        },
      });
      expect(createMed.isError).toBeFalsy();
      const medPayload = parseToolJson<{ createdTaskId: string }>(
        createMed as never,
      );

      const createUrgent = await connA.client.callTool({
        name: "create_task",
        arguments: {
          boardId,
          columnId: todoColId,
          title: "Urgent payment fix",
          description: "Fix webhook retry bug",
          priority: "urgent",
          acceptanceCriteria: ["Retries idempotently"],
        },
      });
      expect(createUrgent.isError).toBeFalsy();
      const urgentPayload = parseToolJson<{ createdTaskId: string }>(
        createUrgent as never,
      );

      // Human-review boundary: create_task into DONE is rejected
      const createDone = await connA.client.callTool({
        name: "create_task",
        arguments: {
          boardId,
          columnId: doneColId,
          title: "Cannot create in Done",
        },
      });
      expect(createDone.isError).toBe(true);
      expect(
        parseToolJson<{ status: number }>(createDone as never).status,
      ).toBe(403);

      // 4. get_next_task picks the URGENT task deterministically
      const nextResult = await connA.client.callTool({
        name: "get_next_task",
        arguments: { boardId },
      });
      expect(nextResult.isError).toBeFalsy();
      const nextPayload = parseToolJson<{
        eligibleCount: number;
        task: { id: string; title: string };
      }>(nextResult as never);
      expect(nextPayload.eligibleCount).toBe(2);
      expect(nextPayload.task.id).toBe(urgentPayload.createdTaskId);

      // 5. get_task & get_task_dependencies
      const taskResult = await connA.client.callTool({
        name: "get_task",
        arguments: { taskId: urgentPayload.createdTaskId },
      });
      expect(taskResult.isError).toBeFalsy();

      const depsResult = await connA.client.callTool({
        name: "get_task_dependencies",
        arguments: { taskId: urgentPayload.createdTaskId },
      });
      expect(depsResult.isError).toBeFalsy();
      expect(
        parseToolJson<{ isBlocked: boolean }>(depsResult as never).isBlocked,
      ).toBe(false);

      // 6. Race claim_task from two concurrent MCP stdio clients -> exact 1 success + 1 409 error
      const [claimResA, claimResB] = await Promise.all([
        connA.client.callTool({
          name: "claim_task",
          arguments: {
            taskId: urgentPayload.createdTaskId,
            agentName: "MCP Agent A",
          },
        }),
        connB.client.callTool({
          name: "claim_task",
          arguments: {
            taskId: urgentPayload.createdTaskId,
            agentName: "MCP Agent B",
          },
        }),
      ]);
      const errorFlags = [Boolean(claimResA.isError), Boolean(claimResB.isError)].sort();
      expect(errorFlags).toEqual([false, true]);
      const failedClaim = claimResA.isError ? claimResA : claimResB;
      expect(
        parseToolJson<{ status: number }>(failedClaim as never).status,
      ).toBe(409);

      // 7. update_task (non-DONE update succeeds; DONE column update rejected 403)
      const updateOk = await connA.client.callTool({
        name: "update_task",
        arguments: {
          taskId: urgentPayload.createdTaskId,
          description: "Fix webhook retry bug with exponential backoff",
        },
      });
      expect(updateOk.isError).toBeFalsy();

      const updateDone = await connA.client.callTool({
        name: "update_task",
        arguments: {
          taskId: urgentPayload.createdTaskId,
          columnId: doneColId,
        },
      });
      expect(updateDone.isError).toBe(true);
      expect(
        parseToolJson<{ status: number }>(updateDone as never).status,
      ).toBe(403);

      // 8. move_task into DONE is rejected with 403
      const moveDone = await connA.client.callTool({
        name: "move_task",
        arguments: {
          taskId: urgentPayload.createdTaskId,
          targetColumnId: doneColId,
          beforeTaskId: null,
        },
      });
      expect(moveDone.isError).toBe(true);
      expect(
        parseToolJson<{ status: number }>(moveDone as never).status,
      ).toBe(403);

      // 9. add_comment + submit_for_review moves card to REVIEW and logs evidence
      const commentRes = await connA.client.callTool({
        name: "add_comment",
        arguments: {
          taskId: urgentPayload.createdTaskId,
          body: "Added idempotency key check and retry backoff.",
        },
      });
      expect(commentRes.isError).toBeFalsy();

      const reviewRes = await connA.client.callTool({
        name: "submit_for_review",
        arguments: {
          taskId: urgentPayload.createdTaskId,
          summary: "Implemented idempotent webhook retries with tests.",
          testsRun: ["npm test", "npm run mcp:test"],
          evidence: ["24/24 unit tests passing"],
        },
      });
      expect(reviewRes.isError).toBeFalsy();
      const reviewPayload = parseToolJson<{
        task: { columnCategory: string; comments: Array<{ body: string }> };
      }>(reviewRes as never);
      expect(reviewPayload.task.columnCategory).toBe("review");
      expect(reviewPayload.task.comments.length).toBeGreaterThanOrEqual(2);

      // Verify move_task works for non-DONE columns (reordering medium card within Todo)
      const moveOk = await connA.client.callTool({
        name: "move_task",
        arguments: {
          taskId: medPayload.createdTaskId,
          targetColumnId: todoColId,
          beforeTaskId: null,
        },
      });
      expect(moveOk.isError).toBeFalsy();

      // 10. Index a project knowledge document and query it via MCP search_project_knowledge
      const docCreate = await apiJson(
        apiBaseUrl,
        `/boards/${boardId}/documents`,
        {
          method: "POST",
          cookie: sessionCookie,
          body: JSON.stringify({
            title: "Webhook Retry ADR",
            sourceType: "adr",
            visibility: "board",
            content:
              "# Webhook Retry ADR\n\n## Idempotency Rationale\nWe store webhook delivery IDs in PostgreSQL so duplicate retries never double-charge customers.",
          }),
        },
      );
      expect(docCreate.status).toBe(201);

      const ragResult = await connA.client.callTool({
        name: "search_project_knowledge",
        arguments: {
          boardId,
          query: "Why do we store webhook delivery IDs in PostgreSQL?",
          limit: 3,
        },
      });
      expect(ragResult.isError).toBeFalsy();
      const ragPayload = parseToolJson<{
        results: Array<{ documentTitle: string; anchor: string; excerpt: string }>;
      }>(ragResult as never);
      expect(ragPayload.results.length).toBeGreaterThanOrEqual(1);
      expect(ragPayload.results[0].documentTitle).toBe("Webhook Retry ADR");
      expect(ragPayload.results[0].anchor).toBe("idempotency-rationale");
    } finally {
      await connA.client.close();
      await connB.client.close();
    }
  });

  test("enforces read-only scopes, immediate revocation, and clean JSON-RPC stdout", async () => {
    // 1. Read-only token allows reads, rejects mutations with 403
    const roConn = await connectMcpClient(apiBaseUrl, readOnlyToken);
    try {
      const boardsRes = await roConn.client.callTool({
        name: "list_boards",
        arguments: {},
      });
      expect(boardsRes.isError).toBeFalsy();

      const createDenied = await roConn.client.callTool({
        name: "create_task",
        arguments: {
          boardId,
          columnId: todoColId,
          title: "Should fail for read-only token",
        },
      });
      expect(createDenied.isError).toBe(true);
      expect(
        parseToolJson<{ status: number }>(createDenied as never).status,
      ).toBe(403);
    } finally {
      await roConn.client.close();
    }

    // 2. Revoking fullToken immediately rejects MCP tool calls with 401
    const revokeRes = await apiJson(
      apiBaseUrl,
      `/workspaces/${workspaceId}/agent-tokens/${fullTokenId}`,
      {
        method: "DELETE",
        cookie: sessionCookie,
      },
    );
    expect(revokeRes.status).toBe(200);

    const revokedConn = await connectMcpClient(apiBaseUrl, fullToken);
    try {
      const afterRevoke = await revokedConn.client.callTool({
        name: "list_boards",
        arguments: {},
      });
      expect(afterRevoke.isError).toBe(true);
      expect(
        parseToolJson<{ status: number }>(afterRevoke as never).status,
      ).toBe(401);
    } finally {
      await revokedConn.client.close();
    }

    // 3. Verify stdout cleanliness: raw child stdout emits ONLY valid JSON-RPC frames
    const rawProc = spawn(process.execPath, [mcpEntry], {
      env: {
        ...process.env,
        KANBAN_API_URL: apiBaseUrl,
        KANBAN_AGENT_TOKEN: readOnlyToken,
      },
      stdio: ["pipe", "pipe", "pipe"],
    });

    const stdoutLines: string[] = [];
    const stderrChunks: string[] = [];

    const responseReceived = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("Timed out waiting for MCP initialize response")),
        10_000,
      );
      let buffer = "";
      rawProc.stdout.on("data", (chunk: Buffer) => {
        buffer += chunk.toString("utf8");
        const parts = buffer.split("\n");
        buffer = parts.pop() ?? "";
        for (const line of parts) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          stdoutLines.push(trimmed);
          clearTimeout(timer);
          resolve();
        }
      });
      rawProc.stderr.on("data", (chunk: Buffer) => {
        stderrChunks.push(chunk.toString("utf8"));
      });
    });

    const initMsg = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "stdout-check", version: "0.1.0" },
      },
    });
    rawProc.stdin.write(`${initMsg}\n`);
    await responseReceived;
    rawProc.kill("SIGTERM");

    expect(stdoutLines.length).toBeGreaterThanOrEqual(1);
    for (const line of stdoutLines) {
      const parsed = JSON.parse(line) as { jsonrpc?: string; id?: number };
      expect(parsed.jsonrpc).toBe("2.0");
    }
    expect(stderrChunks.join("")).toContain("[agentlane-kanban-mcp]");
  });
});
