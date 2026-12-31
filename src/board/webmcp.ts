import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  computeFilteredBoard,
  EMPTY_BOARD_FILTER,
  hasActiveFilter,
  normalizeBoardFilter,
  resolveTaskReference,
  type BoardFilter,
} from "./boardFilter";
import { locate, type Board } from "./model";
import type { StoreMode } from "./storeTypes";
import type { Open, View } from "./useBoardDialog";

export type WebMcpToolAnnotations = {
  readOnlyHint?: boolean;
  idempotentHint?: boolean;
  destructiveHint?: boolean;
  openWorldHint?: boolean;
};

export type WebMcpExecuteContext = {
  signal?: AbortSignal;
};

export type WebMcpToolDefinition<
  TInput extends Record<string, unknown> = Record<string, unknown>,
  TOutput = unknown,
> = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  annotations?: WebMcpToolAnnotations;
  execute: (
    input: TInput,
    context?: WebMcpExecuteContext,
  ) => TOutput | Promise<TOutput>;
};

export type WebMcpRegisterOptions = {
  signal?: AbortSignal;
  exposedTo?: string[];
};

export interface WebMcpHost {
  registerTool: (
    tool: WebMcpToolDefinition,
    options?: WebMcpRegisterOptions,
  ) => unknown | Promise<unknown>;
  unregisterTool?: (name: string) => unknown;
  waitForToolsUntil?: (promise: Promise<unknown>) => void;
}

export type WebMcpHostKind =
  | "document.modelContext"
  | "window.toolManager"
  | "navigator.modelContext"
  | "custom";

export type DetectedWebMcpHost = {
  kind: WebMcpHostKind;
  host: WebMcpHost;
};

export type WebMcpStatus = {
  available: boolean;
  hostKind: WebMcpHostKind | null;
  registeredTools: string[];
};

export const BOARD_WEBMCP_TOOL_NAMES = [
  "filter_board",
  "highlight_tasks",
  "open_task",
  "get_current_selection",
] as const;

type GlobalWithWebMcp = {
  document?: Document & { modelContext?: unknown };
  navigator?: Navigator & { modelContext?: unknown };
  window?: Window & { toolManager?: unknown };
};

function isWebMcpHost(candidate: unknown): candidate is WebMcpHost {
  return (
    typeof candidate === "object" &&
    candidate !== null &&
    typeof (candidate as { registerTool?: unknown }).registerTool === "function"
  );
}

/**
 * Safely feature-detects WebMCP only on the client.
 * Priority matches Chrome's late-2026 spec evolution:
 * 1. document.modelContext (Chrome 150+ Imperative WebMCP API)
 * 2. window.toolManager (W3C WebML CG draft successor)
 * 3. navigator.modelContext (Chrome 146–149 legacy fallback)
 */
export function detectWebMcpHost(
  env?: GlobalWithWebMcp,
): DetectedWebMcpHost | null {
  const doc = env ? env.document : typeof document !== "undefined" ? document : undefined;
  const win = env ? env.window : typeof window !== "undefined" ? window : undefined;
  const nav = env ? env.navigator : typeof navigator !== "undefined" ? navigator : undefined;

  if (doc && isWebMcpHost((doc as { modelContext?: unknown }).modelContext)) {
    return {
      kind: "document.modelContext",
      host: (doc as unknown as { modelContext: WebMcpHost }).modelContext,
    };
  }
  if (win && isWebMcpHost((win as { toolManager?: unknown }).toolManager)) {
    return {
      kind: "window.toolManager",
      host: (win as unknown as { toolManager: WebMcpHost }).toolManager,
    };
  }
  if (nav && isWebMcpHost((nav as { modelContext?: unknown }).modelContext)) {
    return {
      kind: "navigator.modelContext",
      host: (nav as unknown as { modelContext: WebMcpHost }).modelContext,
    };
  }
  return null;
}

export type MockWebMcpRegistrationEvent = {
  type: "register" | "unregister";
  name: string;
  via: "signal" | "unregisterTool" | "registerTool" | "clear";
};

export interface MockWebMcpHost extends WebMcpHost {
  getTools: () => WebMcpToolDefinition[];
  getToolNames: () => string[];
  executeTool: (
    name: string,
    input?: Record<string, unknown>,
    context?: WebMcpExecuteContext,
  ) => Promise<unknown>;
  getEvents: () => MockWebMcpRegistrationEvent[];
  clear: () => void;
}

/**
 * Spec-faithful mock WebMCP host for CI, Vitest unit tests, and Playwright E2E tests.
 * Honors AbortSignal unregistration and rejects duplicate active tool names,
 * matching Chrome's document.modelContext / ToolManager specification.
 */
export function createMockWebMcpHost(): MockWebMcpHost {
  const tools = new Map<string, WebMcpToolDefinition>();
  const events: MockWebMcpRegistrationEvent[] = [];

  return {
    registerTool(tool, options) {
      if (options?.signal?.aborted) {
        return Promise.resolve();
      }
      if (tools.has(tool.name)) {
        return Promise.reject(
          new Error(`WebMCP tool "${tool.name}" is already registered.`),
        );
      }
      tools.set(tool.name, tool);
      events.push({ type: "register", name: tool.name, via: "registerTool" });

      if (options?.signal) {
        const onAbort = () => {
          if (tools.get(tool.name) === tool) {
            tools.delete(tool.name);
            events.push({ type: "unregister", name: tool.name, via: "signal" });
          }
        };
        options.signal.addEventListener("abort", onAbort, { once: true });
      }
      return Promise.resolve();
    },

    unregisterTool(name) {
      if (tools.delete(name)) {
        events.push({
          type: "unregister",
          name,
          via: "unregisterTool",
        });
      }
    },

    waitForToolsUntil(promise) {
      void promise.catch(() => {});
    },

    getTools() {
      return Array.from(tools.values());
    },

    getToolNames() {
      return Array.from(tools.keys());
    },

    async executeTool(name, input = {}, context) {
      const tool = tools.get(name);
      if (!tool) {
        throw new Error(`WebMCP tool "${name}" is not registered.`);
      }
      return await tool.execute(input, context);
    },

    getEvents() {
      return [...events];
    },

    clear() {
      for (const name of Array.from(tools.keys())) {
        tools.delete(name);
        events.push({ type: "unregister", name, via: "clear" });
      }
    },
  };
}

export type BoardWebMcpBindings = {
  getBoard: () => Board | undefined;
  getFilter: () => BoardFilter;
  setFilter: (next: BoardFilter) => void;
  setFilterBarOpen: (open: boolean) => void;
  getHighlightedTaskIds: () => string[];
  setHighlightedTaskIds: (ids: string[]) => void;
  getOpenView: () => View | null;
  open: Open;
  reveal: (taskId: string) => void;
  resolveId: (id: string) => string;
  mode: StoreMode;
  canWrite: boolean;
  onHighlightScroll?: (taskId: string) => void;
  previewBoardChanges?: (input: {
    goal?: string;
    clear?: boolean;
  }) => Promise<{
    ok: boolean;
    previewActive: boolean;
    proposalId?: string;
    proposedItemCount?: number;
    error?: string;
  }>;
};

function asPlainObject(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asOptionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function asOptionalBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

export function createBoardWebMcpTools(
  bindings: BoardWebMcpBindings,
): WebMcpToolDefinition[] {
  const tools: WebMcpToolDefinition[] = [
    {
      name: "filter_board",
      description:
        "Filters visible tasks on the active Kanban board by search query, column, priority, assignee, or blocked/incomplete state, or clears all filters.",
      inputSchema: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Keyword to match against task title, key, description, criteria, or subtasks.",
          },
          column: {
            type: "string",
            description: "Column ID, name, or workflow category to narrow results to.",
          },
          priority: {
            type: "string",
            enum: ["low", "medium", "high", "urgent"],
            description: "Task priority level to match.",
          },
          assignee: {
            type: "string",
            description: 'Assignee name substring, "human", "agent", or "unassigned".',
          },
          onlyBlocked: {
            type: "boolean",
            description: "When true, show only tasks with incomplete dependencies.",
          },
          onlyIncomplete: {
            type: "boolean",
            description: "When true, hide tasks in Done columns.",
          },
          clear: {
            type: "boolean",
            description: "When true, reset all active board filters.",
          },
        },
      },
      outputSchema: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          boardId: { type: "string" },
          boardName: { type: "string" },
          activeFilter: { type: "object" },
          matchedTaskCount: { type: "number" },
          totalTaskCount: { type: "number" },
          matchedTaskIds: { type: "array", items: { type: "string" } },
          matchedTaskKeys: { type: "array", items: { type: "string" } },
        },
      },
      annotations: {
        idempotentHint: true,
      },
      execute(rawInput, context) {
        if (context?.signal?.aborted) {
          return { ok: false, error: "Execution aborted." };
        }
        const board = bindings.getBoard();
        if (!board) {
          return { ok: false, error: "No active board is currently open." };
        }
        const input = asPlainObject(rawInput);
        const clear = asOptionalBoolean(input.clear) === true;
        const nextFilter = clear
          ? EMPTY_BOARD_FILTER
          : normalizeBoardFilter(
              {
                query: asOptionalString(input.query),
                column: asOptionalString(input.column),
                columnId: asOptionalString(input.columnId),
                priority: asOptionalString(input.priority) as BoardFilter["priority"],
                assignee: asOptionalString(input.assignee),
                onlyBlocked: asOptionalBoolean(input.onlyBlocked),
                onlyIncomplete: asOptionalBoolean(input.onlyIncomplete),
              },
              board,
            );

        bindings.setFilter(nextFilter);
        if (hasActiveFilter(nextFilter)) {
          bindings.setFilterBarOpen(true);
        } else if (clear) {
          bindings.setFilterBarOpen(false);
        }

        const result = computeFilteredBoard(board, nextFilter);
        return {
          ok: true,
          boardId: board.id,
          boardName: board.name,
          activeFilter: nextFilter,
          matchedTaskCount: result.matchedTaskCount,
          totalTaskCount: result.totalTaskCount,
          matchedTaskIds: Array.from(result.matchedTaskIds),
          matchedTaskKeys: result.matchedTaskKeys,
        };
      },
    },
    {
      name: "highlight_tasks",
      description:
        "Visually highlights specific tasks on the active Kanban board by task ID, key, or title, or clears highlights.",
      inputSchema: {
        type: "object",
        properties: {
          taskIds: {
            type: "array",
            items: { type: "string" },
            description: "Task IDs, keys, or exact titles to highlight.",
          },
          taskKeys: {
            type: "array",
            items: { type: "string" },
            description: "Task keys (such as PL-1) to highlight.",
          },
          clear: {
            type: "boolean",
            description: "When true, remove all current highlights.",
          },
          scrollToFirst: {
            type: "boolean",
            default: true,
            description: "Reveal and scroll the first highlighted task into view.",
          },
        },
      },
      outputSchema: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          boardId: { type: "string" },
          highlightedTaskIds: { type: "array", items: { type: "string" } },
          highlightedTaskKeys: { type: "array", items: { type: "string" } },
          unresolvedReferences: { type: "array", items: { type: "string" } },
        },
      },
      annotations: {
        idempotentHint: true,
      },
      execute(rawInput, context) {
        if (context?.signal?.aborted) {
          return { ok: false, error: "Execution aborted." };
        }
        const board = bindings.getBoard();
        if (!board) {
          return { ok: false, error: "No active board is currently open." };
        }
        const input = asPlainObject(rawInput);
        if (asOptionalBoolean(input.clear) === true) {
          bindings.setHighlightedTaskIds([]);
          return {
            ok: true,
            boardId: board.id,
            highlightedTaskIds: [],
            highlightedTaskKeys: [],
            unresolvedReferences: [],
          };
        }

        const refs = [
          ...asStringArray(input.taskIds),
          ...asStringArray(input.taskKeys),
        ];
        const highlightedIds: string[] = [];
        const highlightedKeys: string[] = [];
        const unresolved: string[] = [];
        const seen = new Set<string>();

        for (const ref of refs) {
          const found = resolveTaskReference(board, ref);
          if (!found) {
            unresolved.push(ref);
            continue;
          }
          if (!seen.has(found.task.id)) {
            seen.add(found.task.id);
            highlightedIds.push(found.task.id);
            if (found.task.key) highlightedKeys.push(found.task.key);
          }
        }

        bindings.setHighlightedTaskIds(highlightedIds);
        const scrollToFirst = asOptionalBoolean(input.scrollToFirst) ?? true;
        if (scrollToFirst && highlightedIds.length > 0) {
          bindings.reveal(highlightedIds[0]);
          bindings.onHighlightScroll?.(highlightedIds[0]);
        }

        return {
          ok: true,
          boardId: board.id,
          highlightedTaskIds: highlightedIds,
          highlightedTaskKeys: highlightedKeys,
          unresolvedReferences: unresolved,
        };
      },
    },
    {
      name: "open_task",
      description:
        "Opens the task detail dialog for a task on the active Kanban board using its task ID, key, or exact title.",
      inputSchema: {
        type: "object",
        properties: {
          taskId: {
            type: "string",
            description: "Task ID, key, or exact title to open.",
          },
          taskKey: {
            type: "string",
            description: "Task key (such as PL-1) to open.",
          },
          title: {
            type: "string",
            description: "Exact task title to open.",
          },
        },
      },
      annotations: {
        idempotentHint: true,
      },
      execute(rawInput, context) {
        if (context?.signal?.aborted) {
          return { opened: false, error: "Execution aborted." };
        }
        const board = bindings.getBoard();
        if (!board) {
          return { opened: false, error: "No active board is currently open." };
        }
        const input = asPlainObject(rawInput);
        const ref =
          asOptionalString(input.taskId) ??
          asOptionalString(input.taskKey) ??
          asOptionalString(input.title) ??
          "";
        if (!ref.trim()) {
          return {
            opened: false,
            error: "Provide taskId, taskKey, or title to open a task.",
          };
        }
        const found = resolveTaskReference(board, ref);
        if (!found) {
          return {
            opened: false,
            boardId: board.id,
            error: `Task "${ref}" was not found on board "${board.name}".`,
          };
        }
        bindings.reveal(found.task.id);
        bindings.open({ type: "view-task", id: found.task.id });
        return {
          opened: true,
          boardId: board.id,
          task: {
            id: found.task.id,
            key: found.task.key ?? null,
            title: found.task.title,
            columnId: found.column.id,
            columnName: found.column.name,
            priority: found.task.priority ?? "medium",
            assigneeLabel: found.task.assigneeLabel ?? null,
          },
        };
      },
    },
    {
      name: "get_current_selection",
      description:
        "Returns the active board summary, currently open dialog or selected task, active filters, and highlighted tasks.",
      inputSchema: {
        type: "object",
        properties: {},
      },
      outputSchema: {
        type: "object",
        properties: {
          board: { type: ["object", "null"] },
          openView: { type: ["string", "null"] },
          selectedTask: { type: ["object", "null"] },
          activeFilter: { type: "object" },
          filterActive: { type: "boolean" },
          visibleTaskCount: { type: "number" },
          highlightedTaskIds: { type: "array", items: { type: "string" } },
          mode: { type: "string" },
          canWrite: { type: "boolean" },
        },
      },
      annotations: {
        readOnlyHint: true,
      },
      execute(_rawInput, context) {
        if (context?.signal?.aborted) {
          return { ok: false, error: "Execution aborted." };
        }
        const board = bindings.getBoard();
        const filter = bindings.getFilter();
        const openView = bindings.getOpenView();
        const highlightedTaskIds = bindings.getHighlightedTaskIds();

        if (!board) {
          return {
            board: null,
            openView: openView?.type ?? null,
            selectedTask: null,
            activeFilter: filter,
            filterActive: hasActiveFilter(filter),
            visibleTaskCount: 0,
            highlightedTaskIds,
            mode: bindings.mode,
            canWrite: bindings.canWrite,
          };
        }

        const filtered = computeFilteredBoard(board, filter);
        const viewTaskId =
          openView && "id" in openView
            ? bindings.resolveId(openView.id)
            : null;
        const selected = viewTaskId ? locate(board, viewTaskId) : undefined;

        return {
          board: {
            id: board.id,
            name: board.name,
            revision: board.revision ?? null,
            taskCount: filtered.totalTaskCount,
            columns: board.columns.map((c) => ({
              id: c.id,
              name: c.name,
              category: c.category ?? null,
              taskCount: c.tasks.length,
            })),
          },
          openView: openView?.type ?? null,
          selectedTask: selected
            ? {
                id: selected.task.id,
                key: selected.task.key ?? null,
                title: selected.task.title,
                columnId: selected.column.id,
                columnName: selected.column.name,
                priority: selected.task.priority ?? "medium",
                assigneeLabel: selected.task.assigneeLabel ?? null,
              }
            : null,
          activeFilter: filter,
          filterActive: filtered.active,
          visibleTaskCount: filtered.matchedTaskCount,
          highlightedTaskIds,
          mode: bindings.mode,
          canWrite: bindings.canWrite,
        };
      },
    },
  ];

  if (bindings.previewBoardChanges) {
    tools.push({
      name: "preview_board_changes",
      description:
        "Generates and previews non-destructive dashed-outline sprint proposal changes on the active board for human review, or clears an active preview. Never applies changes automatically.",
      inputSchema: {
        type: "object",
        properties: {
          goal: {
            type: "string",
            description:
              "Sprint planning goal used to generate a reviewable proposal preview.",
          },
          clear: {
            type: "boolean",
            description: "When true, dismiss any active sprint change preview.",
          },
        },
      },
      annotations: {
        idempotentHint: true,
      },
      async execute(rawInput, context) {
        if (context?.signal?.aborted) {
          return { ok: false, previewActive: false, error: "Execution aborted." };
        }
        const input = asPlainObject(rawInput);
        return await bindings.previewBoardChanges!({
          goal: asOptionalString(input.goal),
          clear: asOptionalBoolean(input.clear),
        });
      },
    });
  }

  return tools;
}

export function registerBoardWebMcpTools(
  host: WebMcpHost,
  tools: WebMcpToolDefinition[],
): { cleanup: () => void; ready: Promise<void> } {
  const controller = new AbortController();
  const { signal } = controller;

  const ready = Promise.allSettled(
    tools.map((tool) =>
      Promise.resolve().then(() => host.registerTool(tool, { signal })),
    ),
  ).then(() => undefined);

  host.waitForToolsUntil?.(ready);

  const cleanup = () => {
    // Compatibility across Chrome 146–147 (unregisterTool) and Chrome 148+ (AbortSignal).
    for (const tool of tools) {
      try {
        host.unregisterTool?.(tool.name);
      } catch {
        // Ignore host errors during cleanup.
      }
    }
    if (!signal.aborted) {
      controller.abort();
    }
  };

  return { cleanup, ready };
}

/**
 * Registers board-scoped WebMCP tools when a WebMCP host is detected on the client.
 * - Strictly client-only (useEffect): zero SSR hydration mismatch.
 * - Cleans up on board switch and component unmount (safe under React StrictMode double-mount).
 * - Never throws or degrades ordinary UI when WebMCP is absent.
 */
export function useWebMcpBoardTools(
  boardId: string | undefined,
  bindings: BoardWebMcpBindings,
  customHost?: WebMcpHost | null,
): WebMcpStatus {
  const bindingsRef = useRef(bindings);
  // Publish the committed view before a host can observe the dialog opening.
  useLayoutEffect(() => {
    bindingsRef.current = bindings;
  });

  const [status, setStatus] = useState<WebMcpStatus>({
    available: false,
    hostKind: null,
    registeredTools: [],
  });

  const hasPreviewChanges = Boolean(bindings.previewBoardChanges);

  useEffect(() => {
    const detected: DetectedWebMcpHost | null = customHost
      ? { kind: "custom", host: customHost }
      : detectWebMcpHost();

    if (!detected || !boardId) {
      return;
    }

    const proxyBindings: BoardWebMcpBindings = {
      getBoard: () => bindingsRef.current.getBoard(),
      getFilter: () => bindingsRef.current.getFilter(),
      setFilter: (next) => bindingsRef.current.setFilter(next),
      setFilterBarOpen: (open) => bindingsRef.current.setFilterBarOpen(open),
      getHighlightedTaskIds: () => bindingsRef.current.getHighlightedTaskIds(),
      setHighlightedTaskIds: (ids) =>
        bindingsRef.current.setHighlightedTaskIds(ids),
      getOpenView: () => bindingsRef.current.getOpenView(),
      open: (view) => bindingsRef.current.open(view),
      reveal: (taskId) => bindingsRef.current.reveal(taskId),
      resolveId: (id) => bindingsRef.current.resolveId(id),
      get mode() {
        return bindingsRef.current.mode;
      },
      get canWrite() {
        return bindingsRef.current.canWrite;
      },
      onHighlightScroll: (taskId) =>
        bindingsRef.current.onHighlightScroll?.(taskId),
      previewBoardChanges: hasPreviewChanges
        ? (input) =>
            bindingsRef.current.previewBoardChanges
              ? bindingsRef.current.previewBoardChanges(input)
              : Promise.resolve({
                  ok: false,
                  previewActive: false,
                  error: "Sprint preview is unavailable.",
                })
        : undefined,
    };

    const tools = createBoardWebMcpTools(proxyBindings);
    const { cleanup, ready } = registerBoardWebMcpTools(detected.host, tools);
    let active = true;

    void ready.then(() => {
      if (!active) return;
      setStatus({
        available: true,
        hostKind: detected.kind,
        registeredTools: tools.map((t) => t.name),
      });
    });

    return () => {
      active = false;
      cleanup();
    };
  }, [boardId, customHost, hasPreviewChanges]);

  return boardId ? status : { available: false, hostKind: null, registeredTools: [] };
}
