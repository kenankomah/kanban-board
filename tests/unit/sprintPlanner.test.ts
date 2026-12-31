import { describe, expect, it, vi } from "vitest";
import type { SprintProposalItemDto } from "../../shared/contracts";
import {
  validateSprintProposal,
  type PlannerBoardSnapshot,
} from "../../shared/sprint-planner";
import { EMPTY_BOARD_FILTER } from "../../src/board/boardFilter";
import {
  createBoardWebMcpTools,
  createMockWebMcpHost,
  registerBoardWebMcpTools,
} from "../../src/board/webmcp";

function makeBoard(): PlannerBoardSnapshot {
  return {
    id: "board-1",
    revision: 3,
    columns: [
      {
        id: "col-backlog",
        name: "Backlog",
        category: "backlog",
        tasks: [
          {
            id: "t-1",
            key: "PL-1",
            title: "Design schema",
            priority: "medium",
            dependsOnTaskIds: [],
          },
        ],
      },
      {
        id: "col-todo",
        name: "Todo",
        category: "todo",
        tasks: [
          {
            id: "t-2",
            key: "PL-2",
            title: "Build API",
            priority: "high",
            dependsOnTaskIds: ["t-1"],
          },
        ],
      },
      {
        id: "col-done",
        name: "Done",
        category: "done",
        tasks: [],
      },
    ],
  };
}

describe("validateSprintProposal (cycle detection, topological sort & subset revalidation)", () => {
  it("computes deterministic topological order and catches broken dependencies on per-item rejection", () => {
    const board = makeBoard();
    const items: SprintProposalItemDto[] = [
      {
        itemId: "item-1",
        kind: "create_task",
        summary: "Create draft-1",
        rationale: "First step",
        draftKey: "draft-1",
        targetColumnId: "col-todo",
        targetColumnName: "Todo",
        dependsOnRefs: ["t-2"],
        inferred: true,
        before: {},
        after: { title: "Step 1", priority: "high" },
      },
      {
        itemId: "item-2",
        kind: "create_task",
        summary: "Create draft-2",
        rationale: "Second step",
        draftKey: "draft-2",
        targetColumnId: "col-todo",
        targetColumnName: "Todo",
        dependsOnRefs: ["draft-1"],
        inferred: true,
        before: {},
        after: { title: "Step 2", priority: "medium" },
      },
    ];

    const full = validateSprintProposal(items, board);
    expect(full.valid).toBe(true);
    expect(full.cycles).toEqual([]);
    // Prerequisites always appear before dependents
    expect(full.topologicalOrder.indexOf("t-1")).toBeLessThan(
      full.topologicalOrder.indexOf("t-2"),
    );
    expect(full.topologicalOrder.indexOf("t-2")).toBeLessThan(
      full.topologicalOrder.indexOf("draft-1"),
    );
    expect(full.topologicalOrder.indexOf("draft-1")).toBeLessThan(
      full.topologicalOrder.indexOf("draft-2"),
    );

    // Rejecting item-1 while keeping item-2 breaks item-2's dependency on draft-1
    const brokenSubset = validateSprintProposal(items, board, {
      approvedItemIds: ["item-2"],
    });
    expect(brokenSubset.valid).toBe(false);
    expect(brokenSubset.errors.join(" ")).toMatch(/missing or rejected task "draft-1"/i);

    // Keeping only item-1 is valid
    const validSubset = validateSprintProposal(items, board, {
      approvedItemIds: ["item-1"],
    });
    expect(validSubset.valid).toBe(true);
  });

  it("detects dependency cycles across existing and proposed tasks and enforces Done boundary", () => {
    const board = makeBoard();
    const cyclicItems: SprintProposalItemDto[] = [
      {
        itemId: "item-cycle",
        kind: "add_dependency",
        summary: "Make t-1 depend on t-2 (creates cycle t-1 -> t-2 -> t-1)",
        rationale: "Invalid cycle test",
        taskId: "t-1",
        dependsOnRefs: ["t-2"],
        inferred: false,
        before: {},
        after: { dependsOnRefs: ["t-2"] },
      },
      {
        itemId: "item-done-move",
        kind: "move_task",
        summary: "Move t-1 to Done",
        rationale: "Should be blocked when forbidDoneMoves=true",
        taskId: "t-1",
        targetColumnId: "col-done",
        targetColumnName: "Done",
        dependsOnRefs: [],
        inferred: false,
        before: { columnId: "col-backlog" },
        after: { columnId: "col-done" },
      },
    ];

    const res = validateSprintProposal(cyclicItems, board, {
      forbidDoneMoves: true,
    });
    expect(res.valid).toBe(false);
    expect(res.cycles.length).toBeGreaterThanOrEqual(1);
    expect(res.topologicalOrder).toEqual([]);
    expect(res.errors.join(" ")).toMatch(/Done column/i);
  });
});

describe("WebMCP preview_board_changes tool", () => {
  it("registers preview_board_changes when preview binding is provided and triggers/clears preview non-destructively", async () => {
    const host = createMockWebMcpHost();
    const previewSpy = vi.fn(async ({ goal, clear }: { goal?: string; clear?: boolean }) => {
      if (clear) return { ok: true, previewActive: false };
      return {
        ok: true,
        previewActive: true,
        proposalId: "prop-1",
        proposedItemCount: goal ? 3 : 2,
      };
    });

    const tools = createBoardWebMcpTools({
      getBoard: () => ({
        id: "b1",
        name: "Platform",
        columns: [],
      }),
      getFilter: () => EMPTY_BOARD_FILTER,
      setFilter: () => {},
      setFilterBarOpen: () => {},
      getHighlightedTaskIds: () => [],
      setHighlightedTaskIds: () => {},
      getOpenView: () => null,
      open: () => {},
      reveal: () => {},
      resolveId: (id) => id,
      mode: "api",
      canWrite: true,
      previewBoardChanges: previewSpy,
    });

    const reg = registerBoardWebMcpTools(host, tools);
    await reg.ready;

    expect(host.getToolNames()).toContain("preview_board_changes");

    const started = (await host.executeTool("preview_board_changes", {
      goal: "Ship sprint 1",
    })) as { ok: boolean; previewActive: boolean; proposalId: string };
    expect(started.ok).toBe(true);
    expect(started.previewActive).toBe(true);
    expect(started.proposalId).toBe("prop-1");

    const cleared = (await host.executeTool("preview_board_changes", {
      clear: true,
    })) as { ok: boolean; previewActive: boolean };
    expect(cleared.ok).toBe(true);
    expect(cleared.previewActive).toBe(false);

    reg.cleanup();
    expect(host.getToolNames()).toEqual([]);
  });
});
