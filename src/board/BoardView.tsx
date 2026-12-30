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
  const { board, boards } = useWorkspace();
  const [compact, setCompact] = useState(false);
  const total = board?.columns.reduce((sum, c) => sum + c.tasks.length, 0) ?? 0;
  const done = board?.columns.find((c) => columnKey(c.name) === "done");
  const { view, open, complete, announcement } = useBoardDialog(reveal);
  return (
    <>
      <header>
        <div className="identity">
          <button
            className="brand"
            aria-label="Folio — Choose board"
            aria-haspopup="dialog"
            title="Choose or create a board"
            onClick={() => open({ type: "boards" })}
          >
            Folio
          </button>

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
          {board && board.columns.length > 0 && (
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
            disabled={!board?.columns.length}
            onClick={() => open({ type: "create-task" })}
          >
            + <span>New </span>task
          </button>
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
        {!compact && <BoardList open={open} sidebar />}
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
                  : "Create a board to get started."}
              </p>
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
              {!board && (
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

export default function App() {
  return (
    <WorkspaceProvider>
      <BoardView />
    </WorkspaceProvider>
  );
}
