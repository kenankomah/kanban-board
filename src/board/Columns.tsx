import {
  pageSize,
  lastPage,
  type Pages,
  type ShowPage,
} from "./useColumnPages";
import { memo } from "react";
import {
  DragDropContext,
  Droppable,
  Draggable,
  type DropResult,
} from "@hello-pangea/dnd";
import type { Task, Board } from "./model";
import { useWorkspaceActions } from "./WorkspaceProvider";
import { type Open, taskElementId } from "./useBoardDialog";

import { TaskProgress } from "./TaskProgress";
const Card = memo(function Card({
  task,
  index,
  open,
}: {
  task: Task;
  index: number;
  open: Open;
}) {
  return (
    <Draggable
      draggableId={task.id}
      index={index}
      disableInteractiveElementBlocking
    >
      {(provided) => (
        <button
          id={taskElementId(task.id)}
          className="card"
          ref={provided.innerRef}
          {...provided.draggableProps}
          {...provided.dragHandleProps}
          onClick={() => open({ type: "view-task", id: task.id })}
        >
          {task.title}
          <small>
            <TaskProgress task={task} />
          </small>
        </button>
      )}
    </Draggable>
  );
});

export const Columns = memo(function Columns({
  board,
  open,
  pages,
  showPage,
}: {
  board: Board;
  pages: Pages;
  showPage: ShowPage;
  open: Open;
}) {
  const { dispatch, setEditing } = useWorkspaceActions();
  const lanes = board.columns.map((column) => {
    const page = Math.min(pages[column.id] ?? 0, lastPage(column));
    const start = Math.max(page, 0) * pageSize;
    const visible =
      page === -1 ? column.tasks : column.tasks.slice(start, start + pageSize);
    return { column, page, start, visible };
  });
  function move({ source, destination, draggableId }: DropResult) {
    if (
      !destination ||
      (source.droppableId === destination.droppableId &&
        source.index === destination.index)
    )
      return;
    const lane = lanes.find((l) => l.column.id === destination.droppableId);
    if (!lane) return;
    const index = lane.start + destination.index;
    if (lane.page !== -1)
      showPage(lane.column.id, Math.floor(index / pageSize));
    dispatch({
      type: "move",
      id: draggableId,
      to: destination.droppableId,
      index,
    });
  }
  return (
    <DragDropContext
      onBeforeCapture={() => setEditing(true)}
      onDragEnd={(result) => {
        move(result);
        setEditing(false);
      }}
    >
      <div className="columns">
        {lanes.map(({ column, page, visible }) => (
          <section className="lane" key={column.id}>
            <h2>
              {column.name} ({column.tasks.length})
            </h2>
            {lastPage(column) > 0 && (
              <select
                className="page-select"
                aria-label={column.name + " task range"}
                value={page}
                onChange={(e) => showPage(column.id, Number(e.target.value))}
              >
                {Array.from({ length: lastPage(column) + 1 }, (_, i) => (
                  <option key={i} value={i}>
                    Tasks {i * pageSize + 1}–
                    {Math.min((i + 1) * pageSize, column.tasks.length)}
                  </option>
                ))}
                <option value={-1}>Show all tasks</option>
              </select>
            )}
            <Droppable droppableId={column.id}>
              {(provided) => (
                <div
                  className="cards"
                  ref={provided.innerRef}
                  {...provided.droppableProps}
                >
                  {visible.map((task, index) => (
                    <Card key={task.id} task={task} index={index} open={open} />
                  ))}
                  {provided.placeholder}
                </div>
              )}
            </Droppable>
          </section>
        ))}
        <button
          className="new-column"
          onClick={() => open({ type: "edit-board" })}
        >
          + New Column
        </button>
      </div>
    </DragDropContext>
  );
});
