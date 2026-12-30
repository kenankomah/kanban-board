import { memo } from "react";
import {
  DragDropContext,
  Droppable,
  Draggable,
  type DropResult,
} from "@hello-pangea/dnd";
import type { Task, Board } from "./model";
import { useWorkspace } from "./WorkspaceProvider";
import type { Open } from "./BoardView";

export function progress(task: Task) {
  return (
    task.subtasks.filter((s) => s.isCompleted).length +
    " of " +
    task.subtasks.length +
    " subtasks"
  );
}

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
          className="card"
          ref={provided.innerRef}
          {...provided.draggableProps}
          {...provided.dragHandleProps}
          onClick={() => open({ type: "View task", id: task.id })}
        >
          {task.title}
          <small>{progress(task)}</small>
        </button>
      )}
    </Draggable>
  );
});

export function Columns({ board, open }: { board: Board; open: Open }) {
  const { dispatch } = useWorkspace();
  function move({ source, destination, draggableId }: DropResult) {
    if (
      !destination ||
      (source.droppableId === destination.droppableId &&
        source.index === destination.index)
    )
      return;
    dispatch({
      type: "move",
      id: draggableId,
      to: destination.droppableId,
      index: destination.index,
    });
  }
  return (
    <DragDropContext onDragEnd={move}>
      <div className="columns">
        {board.columns.map((column) => (
          <section className="lane" key={column.id}>
            <h2>
              {column.name} ({column.tasks.length})
            </h2>
            <Droppable droppableId={column.id}>
              {(provided) => (
                <div
                  className="cards"
                  ref={provided.innerRef}
                  {...provided.droppableProps}
                >
                  {column.tasks.map((task, index) => (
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
          onClick={() => open({ type: "Edit board" })}
        >
          + New Column
        </button>
      </div>
    </DragDropContext>
  );
}
