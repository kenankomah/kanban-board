"use client";
import { useColumnPages } from "./useColumnPages";
import { useCallback, useMemo, useState } from "react";
import { validateSprintProposal } from "../../shared/sprint-planner";
import {
  computeFilteredBoard,
  EMPTY_BOARD_FILTER,
  hasActiveFilter,
  type BoardFilter,
} from "./boardFilter";
import { BoardFilterBar } from "./BoardFilterBar";
import { ThemeButton } from "./ThemePicker";
import { WorkspaceSwitcher, WorkspaceTrigger } from "./WorkspaceSwitcher";
import { BoardList } from "./BoardList";
import { BoardDialog } from "./BoardDialog";
import {
  boardToPlannerSnapshot,
  type ActiveSprintPreview,
} from "./SprintPlannerPanel";
import { taskElementId, useBoardDialog } from "./useBoardDialog";
import {
  useWorkspace,
  useWorkspaceActions,
  WorkspaceProvider,
} from "./WorkspaceProvider";
import { Columns } from "./Columns";
import { columnKey } from "./model";
import { useWebMcpBoardTools } from "./webmcp";

type ScopedBoardUiState = {
  boardId: string | null;
  filter: BoardFilter;
  filterBarOpen: boolean;
  highlightedTaskIds: string[];
};

function BoardView() {
  const { pages, showPage, reveal } = useColumnPages();
  const store = useWorkspaceActions();
  const { board, boards, auth, realtimeStatus, canWrite } = useWorkspace();
  const [compact, setCompact] = useState(false);
  const [uiState, setUiState] = useState<ScopedBoardUiState>({
    boardId: null,
    filter: EMPTY_BOARD_FILTER,
    filterBarOpen: false,
    highlightedTaskIds: [],
  });
  const [sprintPreview, setSprintPreview] =
    useState<ActiveSprintPreview | null>(null);
  const [applyingPreview, setApplyingPreview] = useState(false);
  const [previewError, setPreviewError] = useState("");

  const activeBoardId = board?.id ?? null;
  const isSameBoard = uiState.boardId === activeBoardId;
  const filter = isSameBoard ? uiState.filter : EMPTY_BOARD_FILTER;
  const filterBarOpen = isSameBoard ? uiState.filterBarOpen : false;
  const highlightedTaskIds = useMemo(
    () => (isSameBoard ? uiState.highlightedTaskIds : []),
    [isSameBoard, uiState.highlightedTaskIds],
  );

  const activePreview =
    sprintPreview && board && sprintPreview.boardId === board.id
      ? sprintPreview
      : null;

  const approvedPreviewItems = useMemo(() => {
    if (!activePreview) return [];
    const approvedSet = new Set(activePreview.approvedItemIds);
    return activePreview.proposal.items.filter((item) =>
      approvedSet.has(item.itemId),
    );
  }, [activePreview]);

  const previewValidation = useMemo(() => {
    if (!activePreview || !board) return null;
    return validateSprintProposal(
      activePreview.proposal.items,
      boardToPlannerSnapshot(board),
      {
        approvedItemIds: activePreview.approvedItemIds,
        forbidDoneMoves: true,
      },
    );
  }, [activePreview, board]);

  const setFilter = useCallback(
    (next: BoardFilter) => {
      setUiState((prev) => ({
        boardId: activeBoardId,
        filter: next,
        filterBarOpen:
          prev.boardId === activeBoardId ? prev.filterBarOpen : false,
        highlightedTaskIds:
          prev.boardId === activeBoardId ? prev.highlightedTaskIds : [],
      }));
    },
    [activeBoardId],
  );

  const setFilterBarOpen = useCallback(
    (nextOpen: boolean) => {
      setUiState((prev) => ({
        boardId: activeBoardId,
        filter:
          prev.boardId === activeBoardId ? prev.filter : EMPTY_BOARD_FILTER,
        filterBarOpen: nextOpen,
        highlightedTaskIds:
          prev.boardId === activeBoardId ? prev.highlightedTaskIds : [],
      }));
    },
    [activeBoardId],
  );

  const setHighlightedTaskIds = useCallback(
    (ids: string[]) => {
      setUiState((prev) => ({
        boardId: activeBoardId,
        filter:
          prev.boardId === activeBoardId ? prev.filter : EMPTY_BOARD_FILTER,
        filterBarOpen:
          prev.boardId === activeBoardId ? prev.filterBarOpen : false,
        highlightedTaskIds: ids,
      }));
    },
    [activeBoardId],
  );

  const total = board?.columns.reduce((sum, c) => sum + c.tasks.length, 0) ?? 0;
  const done =
    board?.columns.find((c) => c.category === "done") ??
    board?.columns.find((c) => columnKey(c.name) === "done");
  const { view, open, complete, announcement } = useBoardDialog(reveal);

  const filtered = useMemo(
    () => (board ? computeFilteredBoard(board, filter) : null),
    [board, filter],
  );
  const highlightedSet = useMemo(
    () => new Set(highlightedTaskIds),
    [highlightedTaskIds],
  );

  const showFilterBar =
    Boolean(board) &&
    (filterBarOpen || hasActiveFilter(filter) || highlightedTaskIds.length > 0);

  const handleRejectPreviewItem = useCallback((itemId: string) => {
    setPreviewError("");
    setSprintPreview((prev) =>
      prev
        ? {
            ...prev,
            approvedItemIds: prev.approvedItemIds.filter((id) => id !== itemId),
          }
        : null,
    );
  }, []);

  async function handleApplyActivePreview() {
    if (!store.apiClient || !board || !activePreview) return;
    setPreviewError("");
    setApplyingPreview(true);
    try {
      const res = await store.apiClient.applySprintProposal(
        board.id,
        activePreview.proposal.id,
        {
          approvedItemIds: activePreview.approvedItemIds,
          expectedBoardRevision: activePreview.proposal.baseBoardRevision,
        },
      );
      store.syncBoardFromServer?.(res.board, { select: true });
      setSprintPreview(null);
      complete(
        `Applied ${res.proposal.appliedItemIds.length} sprint proposal changes`,
      );
    } catch (err) {
      setPreviewError(
        err instanceof Error ? err.message : "Could not apply sprint proposal.",
      );
    } finally {
      setApplyingPreview(false);
    }
  }

  const canPreviewChanges = Boolean(
    store.apiClient && auth?.status === "authenticated" && canWrite,
  );

  const webMcpStatus = useWebMcpBoardTools(board?.id, {
    getBoard: () => board,
    getFilter: () => filter,
    setFilter,
    setFilterBarOpen,
    getHighlightedTaskIds: () => highlightedTaskIds,
    setHighlightedTaskIds,
    getOpenView: () => view,
    open,
    reveal,
    resolveId: (id) => store.resolveId?.(id) ?? id,
    mode: store.mode,
    canWrite,
    onHighlightScroll: (taskId) => {
      requestAnimationFrame(() => {
        document
          .getElementById(taskElementId(taskId))
          ?.scrollIntoView({ block: "nearest", inline: "nearest" });
      });
    },
    previewBoardChanges: canPreviewChanges
      ? async ({ goal, clear }) => {
          if (clear) {
            setSprintPreview(null);
            setPreviewError("");
            return { ok: true, previewActive: false };
          }
          if (!store.apiClient || !board) {
            return {
              ok: false,
              previewActive: false,
              error: "No active server-backed board is open.",
            };
          }
          const trimmedGoal =
            goal?.trim() || `Organize next sprint for ${board.name}`;
          try {
            const proposal = await store.apiClient.createSprintProposal(
              board.id,
              { goal: trimmedGoal },
            );
            const allIds = proposal.items.map((i) => i.itemId);
            setSprintPreview({
              boardId: board.id,
              proposal,
              approvedItemIds: allIds,
            });
            setPreviewError("");
            return {
              ok: true,
              previewActive: true,
              proposalId: proposal.id,
              proposedItemCount: proposal.items.length,
            };
          } catch (err) {
            return {
              ok: false,
              previewActive: false,
              error:
                err instanceof Error
                  ? err.message
                  : "Could not generate sprint preview.",
            };
          }
        }
      : undefined,
  });

  return (
    <>
      <header className="relative flex flex-wrap items-center gap-1 border-0 border-b border-solid border-line">
        <div className="flex flex-1 items-center gap-2 max-[360px]:gap-1 md:min-w-sidebar md:pr-3 md:pl-6">
          <button
            type="button"
            className="navigation-toggle"
            aria-controls="board-navigation"
            aria-label={compact ? "Show navigation" : "Hide navigation"}
            aria-expanded={!compact}
            title={compact ? "Show navigation" : "Hide navigation"}
            onClick={() => setCompact(!compact)}
          >
            <span>
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path
                  className="md:hidden"
                  d={
                    compact
                      ? "M3 5h18M3 12h18M3 19h18"
                      : "M3 5h18M3 12h13M3 19h18"
                  }
                />
                <path className="max-md:hidden" d="m15 5-7 7 7 7" />
              </svg>
            </span>
          </button>
          <span className="brand max-[360px]:text-[19px]">AgentLane</span>
          {auth?.status === "authenticated" && (
            <div className={compact ? "max-md:ml-auto" : "ml-auto md:hidden"}>
              <WorkspaceTrigger header />
            </div>
          )}
        </div>
        <div className="tools flex max-w-full flex-none items-center gap-1 max-[560px]:order-last max-[560px]:basis-full md:gap-1.5">
          {board && board.columns.length > 0 && canWrite && (
            <button
              className="secondary add"
              aria-label="Add new column"
              onClick={() => open({ type: "edit-board", addColumn: true })}
            >
              + <span>New </span>column
            </button>
          )}
          <button
            className="primary add"
            aria-label="Add new task"
            disabled={!canWrite || !board?.columns.length}
            onClick={() => open({ type: "create-task" })}
          >
            + <span>New </span>task
          </button>
          {board && auth?.status === "authenticated" && (
            <div
              className="tools-secondary inline-flex items-center gap-1.5 min-[961px]:ml-1.5 min-[961px]:border-0 min-[961px]:border-l min-[961px]:border-solid min-[961px]:border-line min-[961px]:pl-2.5"
              role="group"
              aria-label="Workspace tools"
            >
              <button
                className="secondary tool-chip"
                aria-label="Sprint planner and summaries"
                onClick={() => open({ type: "sprint-planner" })}
              >
                Plan
              </button>
              <button
                className="secondary tool-chip"
                aria-label="Ask this board"
                onClick={() => open({ type: "ask-board" })}
              >
                Ask AI
              </button>
              <button
                className="secondary tool-chip"
                aria-label="Board activity"
                onClick={() => open({ type: "board-activity" })}
              >
                Activity
              </button>
            </div>
          )}
          {board && (
            <button
              className="icon text-[17px] tracking-[2px]"
              aria-label="Board actions"
              onClick={() => open({ type: "board-actions" })}
            >
              •••
            </button>
          )}
        </div>
        <ThemeButton />
      </header>
      <div className="flex min-h-0 flex-1 max-md:flex-col">
        <div
          id="board-navigation"
          className="navigation-panel"
          inert={compact}
          aria-hidden={compact}
        >
          <BoardList open={open} />
        </div>
        <main className={compact ? "compact" : undefined}>
          <div className="project flex flex-none flex-col justify-center">
            {board && (
              <p className="eyebrow font-mono text-[11px] leading-[normal] font-bold tracking-[1.4px] text-accent uppercase md:text-[12px] short:hidden">
                Project &nbsp; / &nbsp;{" "}
                {String(boards.indexOf(board) + 1).padStart(2, "0")}
              </p>
            )}
            <h1 id="board-heading" tabIndex={-1} title={board?.name}>
              {board?.name ?? "Your projects"}
            </h1>
            {board && (
              <p className="summary">
                {total} {total === 1 ? "task" : "tasks"} &nbsp;·&nbsp;{" "}
                {done
                  ? `${done.tasks.length} completed`
                  : `${board.columns.length} ${board.columns.length === 1 ? "column" : "columns"}`}
                {auth?.activeRole === "viewer" && (
                  <> &nbsp;·&nbsp; Read-only viewer</>
                )}
                {auth?.status === "authenticated" && realtimeStatus && (
                  <>
                    {" "}
                    &nbsp;·&nbsp;{" "}
                    <span
                      className="live-indicator inline-flex items-center gap-[5px] text-[0.82rem]"
                      data-status={realtimeStatus}
                      aria-live="polite"
                    >
                      {realtimeStatus === "connected"
                        ? "Live"
                        : realtimeStatus === "connecting"
                          ? "Connecting…"
                          : "REST mode"}
                    </span>
                  </>
                )}
              </p>
            )}
          </div>
          {board && activePreview && (
            <section
              className="sprint-preview-banner mx-0 mt-0 mb-4 flex flex-wrap items-center justify-between gap-3 rounded-panel border-2 border-dashed border-accent bg-surface px-3.5 py-3"
              aria-label="Sprint proposal preview"
            >
              <div className="flex flex-col gap-1">
                <strong>Sprint preview: {activePreview.proposal.goal}</strong>
                <span className="hint">
                  {activePreview.approvedItemIds.length} of{" "}
                  {activePreview.proposal.items.length} changes selected · base
                  rev {activePreview.proposal.baseBoardRevision}
                </span>
                {previewValidation && !previewValidation.valid && (
                  <p role="alert" className="validation-alert">
                    {previewValidation.errors[0]}
                  </p>
                )}
                {previewError && <p role="alert">{previewError}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="secondary filter-btn"
                  onClick={() => open({ type: "sprint-planner" })}
                >
                  Review diff
                </button>
                {canWrite && (
                  <button
                    type="button"
                    className="primary filter-btn"
                    disabled={
                      applyingPreview ||
                      activePreview.approvedItemIds.length === 0 ||
                      !previewValidation?.valid
                    }
                    onClick={() => void handleApplyActivePreview()}
                  >
                    {applyingPreview
                      ? "Applying…"
                      : `Apply approved (${activePreview.approvedItemIds.length})`}
                  </button>
                )}
                <button
                  type="button"
                  className="secondary filter-btn"
                  onClick={() => {
                    setSprintPreview(null);
                    setPreviewError("");
                  }}
                >
                  Discard preview
                </button>
              </div>
            </section>
          )}
          {board && showFilterBar && filtered && (
            <BoardFilterBar
              board={board}
              filter={filter}
              onChange={setFilter}
              matchedCount={filtered.matchedTaskCount}
              totalCount={filtered.totalTaskCount}
              highlightedCount={highlightedTaskIds.length}
              onClearHighlights={() => setHighlightedTaskIds([])}
              onClose={() => setFilterBarOpen(false)}
            />
          )}
          {board?.columns.length ? (
            <Columns
              pages={pages}
              showPage={showPage}
              key={board.id}
              board={board}
              open={open}
              visibleTaskIds={filtered?.active ? filtered.matchedTaskIds : null}
              highlightedTaskIds={highlightedSet}
              previewItems={approvedPreviewItems}
              onRejectPreviewItem={handleRejectPreviewItem}
            />
          ) : (
            <div className="grid flex-1 place-items-center content-center gap-5 p-6 text-center font-bold text-muted">
              <p>
                {board
                  ? "This board is empty. Create a column to get started."
                  : canWrite
                    ? "Create a board to get started."
                    : "No boards in this workspace yet."}
              </p>
              {canWrite && (
                <button
                  className="primary"
                  onClick={() =>
                    open(
                      board
                        ? { type: "edit-board", addColumn: true }
                        : { type: "create-board" },
                    )
                  }
                >
                  {board ? "+ Add New Column" : "+ Create New Board"}
                </button>
              )}
              {!board && canWrite && (
                <button
                  className="secondary"
                  onClick={() => open({ type: "backups" })}
                >
                  Backups
                </button>
              )}
            </div>
          )}
          <span className="sr-only" role="status">
            {announcement}
          </span>
        </main>
      </div>
      <WorkspaceSwitcher open={open} compact={compact} />
      {view && (
        <BoardDialog
          complete={complete}
          key={view.type}
          view={view}
          open={open}
          onToggleFilters={() => setFilterBarOpen(!showFilterBar)}
          webMcpStatus={webMcpStatus}
          activePreview={activePreview}
          onSetPreview={(next) => {
            setPreviewError("");
            setSprintPreview(next);
          }}
        />
      )}
    </>
  );
}

export default function App({ apiUrl }: { apiUrl?: string } = {}) {
  return (
    <WorkspaceProvider apiUrl={apiUrl}>
      <BoardView />
    </WorkspaceProvider>
  );
}
