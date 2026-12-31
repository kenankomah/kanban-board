"use client";
import { useColumnPages } from "./useColumnPages";
import { useState } from "react";
import { BoardList } from "./BoardList";
import { BoardDialog } from "./BoardDialog";
import { useBoardDialog } from "./useBoardDialog";
import { useWorkspace, WorkspaceProvider } from "./WorkspaceProvider";
import { Columns } from "./Columns";
import { columnKey } from "./model";

function BoardView() {
  const { pages, showPage, reveal } = useColumnPages();
  const { board, boards, auth, realtimeStatus, canWrite } = useWorkspace();
  const [compact, setCompact] = useState(false);
  const total = board?.columns.reduce((sum, c) => sum + c.tasks.length, 0) ?? 0;
  const done =
    board?.columns.find((c) => c.category === "done") ??
    board?.columns.find((c) => columnKey(c.name) === "done");
  const { view, open, complete, announcement } = useBoardDialog(reveal);
  return (
    <>
      <header>
        <div className="identity">
          <span className="brand">Folio</span>

          <button
            className="icon toggle"
            aria-label={compact ? "Show navigation" : "Hide navigation"}
            aria-expanded={!compact}
            title={compact ? "Show navigation" : "Hide navigation"}
            onClick={() => setCompact(!compact)}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              aria-hidden="true"
            >
              <rect x="2" y="3" width="16" height="14" rx="2" />
              <path d="M8 3v14" />
              {compact && <path d="M12 7l3 3-3 3" />}
            </svg>
          </button>
        </div>
        <div className="tools">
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
            <>
              <button
                className="secondary"
                aria-label="Ask this board"
                onClick={() => open({ type: "ask-board" })}
              >
                Ask AI
              </button>
              <button
                className="secondary"
                aria-label="Board activity"
                onClick={() => open({ type: "board-activity" })}
              >
                Activity
              </button>
            </>
          )}
          {board && (
            <button
              className="icon actions"
              aria-label="Board actions"
              onClick={() => open({ type: "board-actions" })}
            >
              •••
            </button>
          )}
        </div>
      </header>
      <div className="board-layout">
        {!compact && <BoardList open={open} />}
        <main className={compact ? "compact" : undefined}>
          <div className="project">
            {board && (
              <p className="eyebrow">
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
                      className={`live-indicator live-${realtimeStatus}`}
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
          {board?.columns.length ? (
            <Columns
              pages={pages}
              showPage={showPage}
              key={board.id}
              board={board}
              open={open}
            />
          ) : (
            <div className="empty">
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
      {view && (
        <BoardDialog
          complete={complete}
          key={view.type}
          view={view}
          open={open}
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
