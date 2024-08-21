import React, { useEffect } from "react";
import Task from "./task";
import { ColumnType } from "../../types";

function Column({
  column,
  columnIndex,
}: {
  column: ColumnType;
  columnIndex: number;
}) {
  const columnColorArray = [
    "bg-[#49c4e5]",
    "bg-[#6471f2]",
    "bg-[#67e2ae]",
    "bg-[#ffa500]",
  ];

  const columnColor = columnColorArray[columnIndex % columnColorArray.length];

  useEffect(() => {
    const droppables = document.querySelectorAll(".swim-lane");
    // console.log("Droppables:", droppables);
    droppables.forEach((zone) => {
      zone.addEventListener("dragover", (e) => {
        e.preventDefault();

        const bottomTask = insertAboveTask(zone, e.clientY);
        const curTask = document.querySelector(".dragging");

        // console.log("Bottom Task:", bottomTask);
        // console.log("Current Task:", curTask);

        if (!bottomTask) {
          zone.appendChild(curTask);
        } else {
          zone.insertBefore(curTask, bottomTask);
        }
      });
    });

    const insertAboveTask = (zone, mouseY) => {
      const els = zone.querySelectorAll(".task:not(.dragging)");

      let closestTask = null;
      let closestOffset = Number.NEGATIVE_INFINITY;

      els.forEach((task) => {
        const { top } = task.getBoundingClientRect();

        const offset = mouseY - top;

        if (offset < 0 && offset > closestOffset) {
          closestOffset = offset;
          closestTask = task;
        }
      });

      return closestTask;
    };
  }, []);

  return (
    <div className="mx-3 w-[280px] min-w-[280px]">
      <div className="flex items-center">
        <div
          className={`${columnColor} mr-3 h-[15px] w-[15px] rounded-full`}
        ></div>
        <p className="text-[15px] font-medium uppercase text-greyText">{`${column?.name} (${column?.tasks?.length})`}</p>
      </div>
      <div className="swim-lane pb-1">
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
      </div>
    </div>
  );
}

export default Column;
