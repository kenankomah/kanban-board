import { Status } from "./Forms";
import { useState } from "react";
import { TaskProgress } from "./TaskProgress";
import { useWorkspace, useWorkspaceActions } from "./WorkspaceProvider";
import type { Board, Column, Task } from "./model";
import type { Complete, Open } from "./useBoardDialog";

export function TaskDetails({
  board,
  column,
  task,
  open,
  complete,
}: {
  board: Board;
  column: Column;
  task: Task;
  open: Open;
  complete: Complete;
}) {
  const { dispatch } = useWorkspaceActions();
  const { canWrite } = useWorkspace();
  const [to, setTo] = useState(column.id);
  return (
    <>
      {task.description && <p className="description">{task.description}</p>}
      <fieldset>
        <legend>
          <TaskProgress task={task} />
        </legend>
        {task.subtasks.map((s) => (
          <label className="check" key={s.id}>
            <input
              type="checkbox"
              disabled={!canWrite}
              checked={s.isCompleted}
              onChange={() =>
                dispatch({ type: "toggle", id: task.id, subtaskId: s.id })
              }
            />
            <span>{s.title}</span>
          </label>
        ))}
      </fieldset>
      {canWrite ? (
        <>
          <Status columns={board.columns} value={to} change={setTo} />
          {to !== column.id ? (
            <div className="row">
              <button className="secondary" onClick={() => setTo(column.id)}>
                Cancel move
              </button>
              <button
                className="primary"
                onClick={() => {
                  dispatch({ type: "move", id: task.id, to });
                  complete("Task moved", task.id);
                }}
              >
                Move task
              </button>
            </div>
          ) : (
            <div className="row">
              <button
                className="secondary"
                onClick={() => open({ type: "edit-task", id: task.id })}
              >
                Edit task
              </button>
              <button
                className="danger"
                onClick={() => open({ type: "delete-task", id: task.id })}
              >
                Delete task
              </button>
            </div>
          )}
        </>
      ) : (
        <p className="summary">
          Status: <strong>{column.name}</strong> (read-only viewer)
        </p>
      )}
    </>
  );
}
