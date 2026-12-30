"use client";
import { useState } from "react";
import { useWorkspace, WorkspaceProvider } from "./WorkspaceProvider";
import { locate } from "./model";
import { Dialog } from "./Dialog";
import { BoardForm, TaskForm, Status } from "./Forms";
import { Columns, progress } from "./Columns";

type View =
  | {
      type:
        | "Boards"
        | "Board actions"
        | "Add new board"
        | "Edit board"
        | "Delete board"
        | "Add new task";
    }
  | { type: "View task" | "Edit task" | "Delete task"; id: string };
export type Open = (view: View | null) => void;

function BoardList({ open }: { open: Open }) {
  const { board, boards, dispatch } = useWorkspace();
  return (
    <nav aria-label="Project boards">
      <h2>All boards ({boards.length})</h2>
      {boards.map((b) => (
        <button
          key={b.id}
          aria-current={board === b ? "page" : undefined}
          onClick={() => {
            dispatch({ type: "select", id: b.id });
            open(null);
          }}
        >
          {b.name}
        </button>
      ))}
      <button
        className="create"
        onClick={() => open({ type: "Add new board" })}
      >
        + Create New Board
      </button>
    </nav>
  );
}

function Overlay({ view, open }: { view: View; open: Open }) {
  const { board, dispatch } = useWorkspace();
  const close = () => open(null);
  const found = board && "id" in view ? locate(board, view.id) : undefined;
  const task = found?.task;
  const title = view.type === "View task" && task ? task.title : view.type;
  function content() {
    switch (view.type) {
      case "Boards":
        return <BoardList open={open} />;
      case "Add new board":
        return <BoardForm close={close} />;
      case "Edit board":
        return <BoardForm board={board} close={close} />;
      case "Board actions":
        return (
          <>
            <button
              className="secondary"
              onClick={() => open({ type: "Edit board" })}
            >
              Edit board
            </button>
            <button
              className="danger"
              onClick={() => open({ type: "Delete board" })}
            >
              Delete board
            </button>
          </>
        );
      case "Delete board":
      case "Delete task":
        return (
          <>
            <p>
              Permanently delete “{task?.title ?? board?.name}” and all its{" "}
              {task ? "subtasks" : "columns and tasks"}?
            </p>
            <div className="row">
              <button className="secondary" onClick={close}>
                Cancel
              </button>
              <button
                className="danger"
                onClick={() => {
                  if (task) dispatch({ type: "deleteTask", id: task.id });
                  else if (board && view.type === "Delete board")
                    dispatch({ type: "deleteBoard", id: board.id });
                  close();
                }}
              >
                Delete
              </button>
            </div>
          </>
        );
      case "Add new task":
      case "Edit task":
        return (
          board && (
            <TaskForm
              board={board}
              task={task}
              column={found?.column ?? board.columns[0]}
              close={close}
            />
          )
        );
      case "View task":
        return (
          board &&
          found &&
          task && (
            <>
              {task.description && (
                <p className="description">{task.description}</p>
              )}
              <fieldset>
                <legend>{progress(task)}</legend>
                {task.subtasks.map((s) => (
                  <label className="check" key={s.id}>
                    <input
                      type="checkbox"
                      checked={s.isCompleted}
                      onChange={() =>
                        dispatch({
                          type: "toggle",
                          id: task.id,
                          subtaskId: s.id,
                        })
                      }
                    />
                    <span>{s.title}</span>
                  </label>
                ))}
              </fieldset>
              <Status
                columns={board.columns}
                value={found.column.id}
                change={(to) => {
                  dispatch({ type: "move", id: task.id, to });
                  close();
                }}
              />
              <div className="row">
                <button
                  className="secondary"
                  onClick={() => open({ type: "Edit task", id: task.id })}
                >
                  Edit task
                </button>
                <button
                  className="danger"
                  onClick={() => open({ type: "Delete task", id: task.id })}
                >
                  Delete task
                </button>
              </div>
            </>
          )
        );
    }
  }
  return (
    <Dialog title={title} close={close}>
      {content()}
    </Dialog>
  );
}

function BoardView() {
  const { board } = useWorkspace();
  const [hidden, setHidden] = useState(false);
  const [view, open] = useState<View | null>(null);
  return (
    <>
      {hidden ? (
        <button
          className="reveal"
          aria-label="Show sidebar"
          onClick={() => setHidden(false)}
        />
      ) : (
        <aside>
          <div className="brand" role="img" aria-label="Kanban" />
          <BoardList open={open} />
          <button className="hide" onClick={() => setHidden(true)}>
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
            onClick={() => open({ type: "Boards" })}
          />
          <h1>{board?.name ?? "Kanban"}</h1>
          <button
            className="primary add"
            aria-label="Add new task"
            disabled={!board?.columns.length}
            onClick={() => open({ type: "Add new task" })}
          >
            +<span> Add New Task</span>
          </button>
          {board && (
            <button
              className="icon actions"
              aria-label="Board actions"
              onClick={() => open({ type: "Board actions" })}
            />
          )}
        </header>
        {board?.columns.length ? (
          <Columns key={board.id} board={board} open={open} />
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
                open({ type: board ? "Edit board" : "Add new board" })
              }
            >
              {board ? "+ Add New Column" : "+ Create New Board"}
            </button>
          </div>
        )}
      </main>
      {view && <Overlay key={view.type} view={view} open={open} />}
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
