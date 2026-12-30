"use client";
import { useColumnPages } from "./useColumnPages";
import { useRef, useLayoutEffect, useState } from "react";
import { BoardList } from "./BoardList";
import { BoardDialog } from "./BoardDialog";
import { useBoardDialog } from "./useBoardDialog";
import { useWorkspace, WorkspaceProvider } from "./WorkspaceProvider";
import { Columns } from "./Columns";
function BoardView() {
  const { pages, showPage, reveal } = useColumnPages();
  const { board } = useWorkspace();
  const [hidden, setHidden] = useState(false);
  const sidebarButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  function toggleSidebar() {
    restoreFocus.current = true;
    setHidden(!hidden);
  }
  useLayoutEffect(() => {
    if (restoreFocus.current) {
      sidebarButton.current?.focus();
      restoreFocus.current = false;
    }
  }, [hidden]);
  const { view, open, complete, announcement } = useBoardDialog(reveal);
  return (
    <>
      {hidden ? (
        <button
          className="reveal"
          aria-label="Show sidebar"
          ref={sidebarButton}
          onClick={toggleSidebar}
        />
      ) : (
        <aside>
          <div className="brand" role="img" aria-label="Kanban" />
          <BoardList open={open} />
          <button className="hide" ref={sidebarButton} onClick={toggleSidebar}>
            Hide Sidebar
          </button>
        </aside>
      )}
      <main>
        <header>
          {hidden && <div className="brand" role="img" aria-label="Kanban" />}
          <button
            className="picker"
            aria-label="Choose board"
            onClick={() => open({ type: "boards" })}
          />
          <h1 id="board-heading" tabIndex={-1}>
            {board?.name ?? "Kanban"}
          </h1>
          <button
            className="primary add"
            aria-label="Add new task"
            disabled={!board?.columns.length}
            onClick={() => open({ type: "create-task" })}
          >
            +<span> Add New Task</span>
          </button>
          {board && (
            <button
              className="icon actions"
              aria-label="Board actions"
              onClick={() => open({ type: "board-actions" })}
            />
          )}
        </header>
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
                open({ type: board ? "edit-board" : "create-board" })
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
