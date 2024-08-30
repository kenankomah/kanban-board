import React, { useEffect, useState } from "react";
import Task from "./task";
import { ColumnType } from "../../types";
import { Droppable } from "react-beautiful-dnd";

function Column({
  column,
  columnIndex,
}: {
  column: ColumnType;
  columnIndex: number;
}) {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    const animation = requestAnimationFrame(() => setEnabled(true));

    return () => {
      cancelAnimationFrame(animation);
      setEnabled(false);
    };
  }, []);

  if (!enabled) {
    return null;
  }

  const columnColorArray = [
    "bg-[#49c4e5]",
    "bg-[#6471f2]",
    "bg-[#67e2ae]",
    "bg-[#ffa500]",
  ];

  const columnColor = columnColorArray[columnIndex % columnColorArray.length];
  const columnId = columnIndex.toString();

  return (
    <Droppable droppableId={columnId}>
      {(provided, snapshot) => (
        // console.log("provided", provided),
        // console.log("snapshot", snapshot),
        <div className="mx-3 w-[280px] min-w-[280px]">
          <div className="flex items-center">
            <div
              className={`${columnColor} mr-3 h-[15px] w-[15px] rounded-full`}
            ></div>
            <p className="text-[15px] font-medium uppercase text-greyText">{`${column?.name} (${column?.tasks?.length})`}</p>
          </div>
          <div
            className="swim-lane pb-1"
            ref={provided.innerRef}
            {...provided.droppableProps}
            // isDraggingOver={snapshot.isDraggingOver}
            // data-isdraggingover={snapshot.isDraggingOver}
          >
            {column.tasks.map((task, index) => {
              return (
                <Task
                  key={task.title + index}
                  task={task}
                  taskIndex={index}
                  columnIndex={columnIndex}
                />
              );
            })}
            {provided.placeholder}
          </div>
        </div>
      )}
    </Droppable>
  );
}

export default Column;
