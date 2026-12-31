import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { createElement } from "react";
import App from "../../src/board/BoardView";
import {
  computeFilteredBoard,
  EMPTY_BOARD_FILTER,
  isTaskBlocked,
  normalizeBoardFilter,
  resolveTaskReference,
  type BoardFilter,
} from "../../src/board/boardFilter";
import type { Board } from "../../src/board/model";
import type { View } from "../../src/board/useBoardDialog";
import {
  BOARD_WEBMCP_TOOL_NAMES,
  createBoardWebMcpTools,
  createMockWebMcpHost,
  detectWebMcpHost,
  registerBoardWebMcpTools,
} from "../../src/board/webmcp";

function makeSampleBoard(): Board {
  return {
    id: "board-1",
    name: "Platform Launch",
    revision: 4,
    columns: [
      {
        id: "col-todo",
        name: "Todo",
        category: "todo",
        tasks: [
          {
            id: "task-1",
            key: "PL-1",
            title: "Build onboarding flow",
            description: "Create sign-up and workspace verification.",
            priority: "high",
            assigneeType: "user",
            assigneeLabel: "Alice",
            subtasks: [
              { id: "sub-1", title: "Wire form", isCompleted: false },
            ],
            dependsOnTaskIds: [],
          },
          {
            id: "task-2",
            key: "PL-2",
            title: "Ship billing webhook",
            description: "Verify signatures and idempotency keys.",
            priority: "urgent",
            assigneeType: "agent",
            assigneeLabel: "Cursor Agent",
            subtasks: [],
            dependsOnTaskIds: ["task-1"],
          },
        ],
      },
      {
        id: "col-done",
        name: "Done",
        category: "done",
        tasks: [
          {
            id: "task-3",
            key: "PL-3",
            title: "Provision PostgreSQL database",
            description: "Enable pgvector extension.",
            priority: "low",
            subtasks: [],
            dependsOnTaskIds: [],
          },
        ],
      },
    ],
  };
}

describe("boardFilter helpers", () => {
  it("filters tasks by query, column name/id, priority, assignee, blocked, and incomplete status", () => {
    const board = makeSampleBoard();

    expect(isTaskBlocked(board.columns[0].tasks[0], board)).toBe(false);
    expect(isTaskBlocked(board.columns[0].tasks[1], board)).toBe(true);

    const byQuery = computeFilteredBoard(
      board,
      normalizeBoardFilter({ query: "pgvector" }, board),
    );
    expect(Array.from(byQuery.matchedTaskIds)).toEqual(["task-3"]);

    const byColumnName = computeFilteredBoard(
      board,
      normalizeBoardFilter({ column: "Todo" }, board),
    );
    expect(byColumnName.matchedTaskCount).toBe(2);

    const byPriority = computeFilteredBoard(
      board,
      normalizeBoardFilter({ priority: "urgent" }, board),
    );
    expect(byPriority.matchedTaskKeys).toEqual(["PL-2"]);

    const byBlocked = computeFilteredBoard(
      board,
      normalizeBoardFilter({ onlyBlocked: true }, board),
    );
    expect(Array.from(byBlocked.matchedTaskIds)).toEqual(["task-2"]);

    const byAssignee = computeFilteredBoard(
      board,
      normalizeBoardFilter({ assignee: "unassigned" }, board),
    );
    expect(Array.from(byAssignee.matchedTaskIds)).toEqual(["task-3"]);

    const byIncomplete = computeFilteredBoard(
      board,
      normalizeBoardFilter({ onlyIncomplete: true }, board),
    );
    expect(byIncomplete.matchedTaskCount).toBe(2);
  });

  it("resolves tasks by id, case-insensitive key, or exact title", () => {
    const board = makeSampleBoard();
    expect(resolveTaskReference(board, "task-1")?.task.id).toBe("task-1");
    expect(resolveTaskReference(board, "pl-2")?.task.id).toBe("task-2");
    expect(
      resolveTaskReference(board, "provision postgresql database")?.task.id,
    ).toBe("task-3");
    expect(resolveTaskReference(board, "nonexistent")).toBeNull();
  });
});

describe("WebMCP feature detection, registration lifecycle, and tools", () => {
  it("feature-detects hosts safely in spec priority order and returns null when absent", () => {
    expect(detectWebMcpHost({})).toBeNull();

    const docHost = createMockWebMcpHost();
    const winHost = createMockWebMcpHost();
    const navHost = createMockWebMcpHost();

    expect(
      detectWebMcpHost({
        document: { modelContext: docHost } as unknown as Document,
        window: { toolManager: winHost } as unknown as Window,
        navigator: { modelContext: navHost } as unknown as Navigator,
      })?.kind,
    ).toBe("document.modelContext");

    expect(
      detectWebMcpHost({
        window: { toolManager: winHost } as unknown as Window,
        navigator: { modelContext: navHost } as unknown as Navigator,
      })?.kind,
    ).toBe("window.toolManager");

    expect(
      detectWebMcpHost({
        navigator: { modelContext: navHost } as unknown as Navigator,
      })?.kind,
    ).toBe("navigator.modelContext");
  });

  it("renders BoardView on SSR without WebMCP globals or hydration side effects", () => {
    const html = renderToString(createElement(App));
    expect(html).toContain("AgentLane");
    expect(html).not.toContain("Browser tools active");
  });

  it("registers board-scoped tools, cleans up via AbortSignal under StrictMode remounts and board switches, and executes all 4 tools", async () => {
    const host = createMockWebMcpHost();
    let board: Board = makeSampleBoard();
    let filter: BoardFilter = EMPTY_BOARD_FILTER;
    let filterBarOpen = false;
    let highlighted: string[] = [];
    let openView: View | null = null;
    const revealed: string[] = [];
    const scrolled: string[] = [];

    const makeBindings = () => ({
      getBoard: () => board,
      getFilter: () => filter,
      setFilter: (next: BoardFilter) => {
        filter = next;
      },
      setFilterBarOpen: (next: boolean) => {
        filterBarOpen = next;
      },
      getHighlightedTaskIds: () => highlighted,
      setHighlightedTaskIds: (ids: string[]) => {
        highlighted = ids;
      },
      getOpenView: () => openView,
      open: (view: View | null) => {
        openView = view;
      },
      reveal: (taskId: string) => {
        revealed.push(taskId);
      },
      resolveId: (id: string) => id,
      mode: "api" as const,
      canWrite: true,
      onHighlightScroll: (taskId: string) => {
        scrolled.push(taskId);
      },
    });

    // Simulate React StrictMode mount -> cleanup -> remount with zero duplicate rejections
    const firstTools = createBoardWebMcpTools(makeBindings());
    const mount1 = registerBoardWebMcpTools(host, firstTools);
    await mount1.ready;
    expect(host.getToolNames()).toEqual([...BOARD_WEBMCP_TOOL_NAMES]);

    mount1.cleanup();
    expect(host.getToolNames()).toEqual([]);

    const secondTools = createBoardWebMcpTools(makeBindings());
    const mount2 = registerBoardWebMcpTools(host, secondTools);
    await mount2.ready;
    expect(host.getToolNames()).toEqual([...BOARD_WEBMCP_TOOL_NAMES]);

    // 1. filter_board
    const filterResult = (await host.executeTool("filter_board", {
      onlyBlocked: true,
    })) as { ok: boolean; matchedTaskCount: number; matchedTaskKeys: string[] };
    expect(filterResult.ok).toBe(true);
    expect(filterResult.matchedTaskCount).toBe(1);
    expect(filterResult.matchedTaskKeys).toEqual(["PL-2"]);
    expect(filterBarOpen).toBe(true);

    // 2. highlight_tasks
    const highlightResult = (await host.executeTool("highlight_tasks", {
      taskKeys: ["PL-1", "MISSING-99"],
    })) as {
      ok: boolean;
      highlightedTaskIds: string[];
      unresolvedReferences: string[];
    };
    expect(highlightResult.ok).toBe(true);
    expect(highlightResult.highlightedTaskIds).toEqual(["task-1"]);
    expect(highlightResult.unresolvedReferences).toEqual(["MISSING-99"]);
    expect(revealed).toContain("task-1");
    expect(scrolled).toContain("task-1");

    // 3. open_task
    const openResult = (await host.executeTool("open_task", {
      taskKey: "PL-2",
    })) as { opened: boolean; task: { id: string; title: string } };
    expect(openResult.opened).toBe(true);
    expect(openResult.task.id).toBe("task-2");
    expect(openView).toEqual({ type: "view-task", id: "task-2" });

    // 4. get_current_selection
    const selection = (await host.executeTool("get_current_selection")) as {
      board: { id: string; name: string };
      openView: string;
      selectedTask: { key: string };
      filterActive: boolean;
      visibleTaskCount: number;
      highlightedTaskIds: string[];
    };
    expect(selection.board.id).toBe("board-1");
    expect(selection.openView).toBe("view-task");
    expect(selection.selectedTask.key).toBe("PL-2");
    expect(selection.filterActive).toBe(true);
    expect(selection.visibleTaskCount).toBe(1);
    expect(selection.highlightedTaskIds).toEqual(["task-1"]);

    // Clear filters via filter_board
    const cleared = (await host.executeTool("filter_board", {
      clear: true,
    })) as { ok: boolean; matchedTaskCount: number };
    expect(cleared.ok).toBe(true);
    expect(cleared.matchedTaskCount).toBe(3);
    expect(filterBarOpen).toBe(false);

    // Aborted execution context returns clean error without mutating state
    const execAbort = new AbortController();
    execAbort.abort();
    const aborted = (await host.executeTool(
      "open_task",
      { taskKey: "PL-1" },
      { signal: execAbort.signal },
    )) as { opened: boolean; error: string };
    expect(aborted.opened).toBe(false);
    expect(aborted.error).toMatch(/aborted/i);

    // Board switch cleanup + fresh registration on board-2
    mount2.cleanup();
    expect(host.getToolNames()).toEqual([]);

    board = {
      id: "board-2",
      name: "Roadmap",
      columns: [
        {
          id: "c2",
          name: "Backlog",
          tasks: [
            {
              id: "t-rm-1",
              key: "RM-1",
              title: "Plan Q2 launch",
              description: "",
              subtasks: [],
            },
          ],
        },
      ],
    };
    filter = EMPTY_BOARD_FILTER;
    highlighted = [];
    openView = null;

    const mount3 = registerBoardWebMcpTools(
      host,
      createBoardWebMcpTools(makeBindings()),
    );
    await mount3.ready;
    const selection2 = (await host.executeTool("get_current_selection")) as {
      board: { id: string; name: string };
    };
    expect(selection2.board.id).toBe("board-2");
    expect(selection2.board.name).toBe("Roadmap");

    // Unmount leaves zero registered tools
    mount3.cleanup();
    expect(host.getToolNames()).toEqual([]);
  });

  it("supports AbortSignal-only hosts without unregisterTool (Chrome 148+ spec)", async () => {
    const tools = new Map<string, unknown>();
    const waitSpy = vi.fn();
    const abortOnlyHost = {
      registerTool(
        tool: { name: string },
        options?: { signal?: AbortSignal },
      ) {
        tools.set(tool.name, tool);
        options?.signal?.addEventListener(
          "abort",
          () => {
            tools.delete(tool.name);
          },
          { once: true },
        );
        return Promise.resolve();
      },
      waitForToolsUntil: waitSpy,
    };

    const board = makeSampleBoard();
    const reg = registerBoardWebMcpTools(
      abortOnlyHost,
      createBoardWebMcpTools({
        getBoard: () => board,
        getFilter: () => EMPTY_BOARD_FILTER,
        setFilter: () => {},
        setFilterBarOpen: () => {},
        getHighlightedTaskIds: () => [],
        setHighlightedTaskIds: () => {},
        getOpenView: () => null,
        open: () => {},
        reveal: () => {},
        resolveId: (id) => id,
        mode: "local",
        canWrite: true,
      }),
    );
    await reg.ready;
    expect(waitSpy).toHaveBeenCalledTimes(1);
    expect(tools.size).toBe(4);

    reg.cleanup();
    expect(tools.size).toBe(0);
  });
});
