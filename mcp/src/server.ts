import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { KanbanApiClient, KanbanApiError } from "./api-client.js";

const priorityEnum = z.enum(["low", "medium", "high", "urgent"]);

function okJson(data: unknown): CallToolResult {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

function errorResult(error: unknown): CallToolResult {
  if (error instanceof KanbanApiError) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              error: error.message,
              status: error.status,
              details: error.payload ?? undefined,
            },
            null,
            2,
          ),
        },
      ],
    };
  }

  const message =
    error instanceof Error ? error.message : "Unexpected MCP tool error.";
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: JSON.stringify({ error: message }, null, 2),
      },
    ],
  };
}

async function runTool(fn: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    const result = await fn();
    return okJson(result);
  } catch (error) {
    return errorResult(error);
  }
}

export function createKanbanMcpServer(api: KanbanApiClient): McpServer {
  const server = new McpServer({
    name: "agentlane-kanban-mcp",
    version: "0.1.0",
  });

  // 1. list_boards
  server.registerTool(
    "list_boards",
    {
      title: "List Kanban Boards",
      description:
        "List all boards accessible to the current workspace agent token, including board IDs, key prefixes, revisions, and column counts.",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    () =>
      runTool(async () => {
        const res = await api.listBoards();
        return {
          workspace: res.workspace,
          boards: res.boards.map((board) => ({
            id: board.id,
            name: board.name,
            keyPrefix: board.keyPrefix,
            revision: board.revision,
            columnCount: board.columns.length,
            taskCount: board.columns.reduce(
              (sum, col) => sum + col.tasks.length,
              0,
            ),
            columns: board.columns.map((col) => ({
              id: col.id,
              name: col.name,
              category: col.category,
              taskCount: col.tasks.length,
            })),
          })),
        };
      }),
  );

  // 2. get_board
  server.registerTool(
    "get_board",
    {
      title: "Get Kanban Board",
      description:
        "Fetch a full Kanban board by ID, including columns, workflow categories, board revision, and tasks.",
      inputSchema: {
        boardId: z.string().min(1).describe("The ID of the board to fetch."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    ({ boardId }) => runTool(() => api.getBoard(boardId)),
  );

  // 3. get_task
  server.registerTool(
    "get_task",
    {
      title: "Get Task Details",
      description:
        "Fetch complete details for a task, including description, priority, assignee, acceptance criteria, subtasks, dependencies, and comments.",
      inputSchema: {
        taskId: z.string().min(1).describe("The ID of the task to inspect."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    ({ taskId }) => runTool(() => api.getTask(taskId)),
  );

  // 4. get_task_dependencies
  server.registerTool(
    "get_task_dependencies",
    {
      title: "Get Task Dependencies",
      description:
        "Inspect upstream prerequisites, incomplete blockers (blockedBy), and downstream dependent tasks for a given task.",
      inputSchema: {
        taskId: z
          .string()
          .min(1)
          .describe("The ID of the task whose dependency graph to inspect."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    ({ taskId }) => runTool(() => api.getTaskDependencies(taskId)),
  );

  // 5. get_next_task
  server.registerTool(
    "get_next_task",
    {
      title: "Get Next Eligible Task",
      description:
        "Deterministically select the highest-priority unblocked, unassigned task ready for work on a board (priority urgent > high > medium > low, then board order; excludes in-progress, review, done, and blocked tasks).",
      inputSchema: {
        boardId: z
          .string()
          .min(1)
          .describe("The board ID to query for the next eligible task."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    ({ boardId }) => runTool(() => api.getNextTask(boardId)),
  );

  // 6. claim_task
  server.registerTool(
    "claim_task",
    {
      title: "Claim Task",
      description:
        "Atomically claim an unassigned, unblocked task, assign it to this agent, and move it into the board's IN_PROGRESS column. Rejects with HTTP 409 if another agent or user claimed it first or if prerequisites are incomplete.",
      inputSchema: {
        taskId: z.string().min(1).describe("The ID of the task to claim."),
        agentName: z
          .string()
          .min(1)
          .max(120)
          .optional()
          .describe("Optional display label for this coding agent."),
        expectedBoardRevision: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("Optional optimistic concurrency board revision."),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    ({ taskId, agentName, expectedBoardRevision }) =>
      runTool(async () => {
        const res = await api.claimTask(taskId, {
          ...(agentName ? { agentName } : {}),
          ...(expectedBoardRevision !== undefined
            ? { expectedBoardRevision }
            : {}),
        });
        return {
          task: res.task,
          boardRevision:
            typeof res.board === "object" &&
            res.board !== null &&
            "revision" in res.board
              ? (res.board as { revision: number }).revision
              : undefined,
        };
      }),
  );

  // 7. add_comment
  server.registerTool(
    "add_comment",
    {
      title: "Add Task Comment",
      description:
        "Append a progress note, question, or implementation comment attributed to this agent on a task.",
      inputSchema: {
        taskId: z.string().min(1).describe("The ID of the task to comment on."),
        body: z
          .string()
          .min(1)
          .max(10000)
          .describe("Comment text to record on the task."),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    ({ taskId, body }) => runTool(() => api.addComment(taskId, { body })),
  );

  // 8. submit_for_review
  server.registerTool(
    "submit_for_review",
    {
      title: "Submit Task For Human Review",
      description:
        "Move a task to the board's REVIEW column (never DONE) and record a structured review comment containing your summary, tests run, and verification evidence. A human reviewer approves and moves the task to DONE.",
      inputSchema: {
        taskId: z
          .string()
          .min(1)
          .describe("The ID of the task ready for human review."),
        summary: z
          .string()
          .min(1)
          .max(10000)
          .describe("Concise summary of the completed implementation."),
        testsRun: z
          .array(z.string().min(1).max(500))
          .max(50)
          .default([])
          .describe("List of test commands or checks executed."),
        evidence: z
          .array(z.string().min(1).max(1000))
          .max(50)
          .default([])
          .describe(
            "Verification evidence such as commit SHAs, file paths, or test pass summaries.",
          ),
        expectedBoardRevision: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("Optional optimistic concurrency board revision."),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    ({ taskId, summary, testsRun, evidence, expectedBoardRevision }) =>
      runTool(async () => {
        const res = await api.submitForReview(taskId, {
          summary,
          testsRun,
          evidence,
          ...(expectedBoardRevision !== undefined
            ? { expectedBoardRevision }
            : {}),
        });
        return {
          task: res.task,
          comment: res.comment,
          boardRevision:
            typeof res.board === "object" &&
            res.board !== null &&
            "revision" in res.board
              ? (res.board as { revision: number }).revision
              : undefined,
        };
      }),
  );

  // 9. create_task
  server.registerTool(
    "create_task",
    {
      title: "Create Task",
      description:
        "Create a new task in a non-DONE column on a board (requires task:write scope). Agents cannot create tasks directly in DONE.",
      inputSchema: {
        boardId: z.string().min(1).describe("Target board ID."),
        columnId: z
          .string()
          .min(1)
          .describe("Target column ID (cannot be a DONE column)."),
        title: z.string().min(1).max(160).describe("Task title."),
        description: z
          .string()
          .max(4000)
          .optional()
          .describe("Optional task description."),
        priority: priorityEnum
          .optional()
          .describe("Optional priority: low, medium, high, or urgent."),
        acceptanceCriteria: z
          .array(z.string().min(1).max(300))
          .max(30)
          .optional()
          .describe("Optional list of acceptance criteria."),
        subtasks: z
          .array(
            z.object({
              title: z.string().min(1).max(200),
              isCompleted: z.boolean().optional(),
            }),
          )
          .max(50)
          .optional()
          .describe("Optional checklist subtasks."),
        expectedBoardRevision: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("Optional optimistic concurrency board revision."),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    ({
      boardId,
      columnId,
      title,
      description,
      priority,
      acceptanceCriteria,
      subtasks,
      expectedBoardRevision,
    }) =>
      runTool(async () => {
        const res = (await api.createTask(boardId, {
          columnId,
          title,
          ...(description !== undefined ? { description } : {}),
          ...(priority !== undefined ? { priority } : {}),
          ...(acceptanceCriteria !== undefined ? { acceptanceCriteria } : {}),
          ...(subtasks !== undefined ? { subtasks } : {}),
          ...(expectedBoardRevision !== undefined
            ? { expectedBoardRevision }
            : {}),
        })) as {
          createdTaskId: string;
          board: {
            id: string;
            revision: number;
            columns: Array<{ id: string; tasks: Array<Record<string, unknown>> }>;
          };
        };
        const targetCol = res.board.columns.find((c) => c.id === columnId);
        const createdTask =
          targetCol?.tasks.find((t) => t.id === res.createdTaskId) ??
          targetCol?.tasks[targetCol.tasks.length - 1] ??
          null;
        return {
          createdTaskId: res.createdTaskId,
          boardId: res.board.id,
          boardRevision: res.board.revision,
          task: createdTask,
        };
      }),
  );

  // 10. update_task
  server.registerTool(
    "update_task",
    {
      title: "Update Task",
      description:
        "Update a task's title, description, priority, acceptance criteria, subtasks, or non-DONE column (requires task:write scope). Agents cannot move tasks to DONE.",
      inputSchema: {
        taskId: z.string().min(1).describe("ID of the task to update."),
        expectedBoardRevision: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe(
            "Expected board revision for optimistic concurrency. If omitted, the latest revision is fetched first.",
          ),
        title: z.string().min(1).max(160).optional(),
        description: z.string().max(4000).optional(),
        priority: priorityEnum.optional(),
        columnId: z
          .string()
          .min(1)
          .optional()
          .describe("Target column ID (cannot be a DONE column)."),
        acceptanceCriteria: z
          .array(z.string().min(1).max(300))
          .max(30)
          .optional(),
        subtasks: z
          .array(
            z.object({
              id: z.string().min(1).optional(),
              title: z.string().min(1).max(200),
              isCompleted: z.boolean(),
            }),
          )
          .max(50)
          .optional(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    ({
      taskId,
      expectedBoardRevision,
      title,
      description,
      priority,
      columnId,
      acceptanceCriteria,
      subtasks,
    }) =>
      runTool(async () => {
        let revision = expectedBoardRevision;
        if (revision === undefined) {
          const current = (await api.getTask(taskId)) as {
            boardRevision: number;
          };
          revision = current.boardRevision;
        }
        const board = (await api.updateTask(taskId, {
          expectedBoardRevision: revision,
          ...(title !== undefined ? { title } : {}),
          ...(description !== undefined ? { description } : {}),
          ...(priority !== undefined ? { priority } : {}),
          ...(columnId !== undefined ? { columnId } : {}),
          ...(acceptanceCriteria !== undefined ? { acceptanceCriteria } : {}),
          ...(subtasks !== undefined ? { subtasks } : {}),
        })) as { id: string; revision: number };
        const updatedTask = await api.getTask(taskId);
        return {
          boardId: board.id,
          boardRevision: board.revision,
          task: updatedTask,
        };
      }),
  );

  // 11. move_task
  server.registerTool(
    "move_task",
    {
      title: "Move Task",
      description:
        "Move a task to another column or position (requires task:write scope). Backend policies forbid agents from moving tasks into a DONE column; use submit_for_review instead.",
      inputSchema: {
        taskId: z.string().min(1).describe("ID of the task to move."),
        targetColumnId: z
          .string()
          .min(1)
          .describe("Target column ID (cannot be a DONE column)."),
        beforeTaskId: z
          .string()
          .min(1)
          .nullable()
          .default(null)
          .describe(
            "Optional task ID in the target column to insert before, or null to append.",
          ),
        expectedBoardRevision: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe(
            "Expected board revision for optimistic concurrency. If omitted, the latest revision is fetched first.",
          ),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    ({ taskId, targetColumnId, beforeTaskId, expectedBoardRevision }) =>
      runTool(async () => {
        let revision = expectedBoardRevision;
        if (revision === undefined) {
          const current = (await api.getTask(taskId)) as {
            boardRevision: number;
          };
          revision = current.boardRevision;
        }
        const board = (await api.moveTask(taskId, {
          targetColumnId,
          beforeTaskId,
          expectedBoardRevision: revision,
        })) as { id: string; revision: number };
        const movedTask = await api.getTask(taskId);
        return {
          boardId: board.id,
          boardRevision: board.revision,
          task: movedTask,
        };
      }),
  );

  // 12. search_project_knowledge
  server.registerTool(
    "search_project_knowledge",
    {
      title: "Search Project Knowledge (RAG)",
      description:
        "Search indexed project specifications, ADRs, briefs, and notes scoped strictly to this board and workspace using hybrid full-text (tsvector) + semantic (pgvector) retrieval. Returns server-constructed citations with document title, section heading, anchor, and excerpt.",
      inputSchema: {
        boardId: z
          .string()
          .min(1)
          .describe("The board ID whose project memory to search."),
        query: z
          .string()
          .min(1)
          .max(1000)
          .describe("Natural-language question or keyword search query."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(20)
          .optional()
          .describe("Maximum number of cited chunks to return (default 5)."),
        mode: z
          .enum(["hybrid", "keyword", "vector"])
          .optional()
          .describe("Retrieval strategy: hybrid (default), keyword, or vector."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
    },
    ({ boardId, query, limit, mode }) =>
      runTool(() =>
        api.searchProjectKnowledge(boardId, {
          query,
          ...(limit !== undefined ? { limit } : {}),
          ...(mode !== undefined ? { mode } : {}),
        }),
      ),
  );

  return server;
}
