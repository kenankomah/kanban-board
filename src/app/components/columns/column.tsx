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

    const blankTask = document.createElement("div");
    blankTask.innerHTML = "Drop Here";
    blankTask.style.display = "none";
    blankTask.className =
      "task blank dragging hover:text-m my-6 cursor-pointer rounded-lg bg-white p-4 font-bold drop-shadow-md transition-all duration-500 ease-in-out last:mb-20 hover:text-mainPurple hover:shadow-lg";

    droppables.forEach((zone) => {
      zone.addEventListener("dragover", (e) => {
        e.preventDefault();

        const bottomTask = insertAboveTask(zone, e.clientY);
        const curTask = document.querySelector(".dragging");

        // console.log("Bottom Task:", bottomTask);
        // console.log("Current Task:", curTask);

        if (!bottomTask) {
          zone.appendChild(curTask);
          // zone.appendChild(blankTask);
        } else {
          zone.insertBefore(curTask, bottomTask);
          // zone.insertBefore(blankTask, bottomTask);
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

    return () => {
      if (document.querySelector(".blank")) {
        // document.removeChild(blankTask);
        document.querySelector(".blank").remove();
      }
      droppables.forEach((zone) => {
        zone.removeEventListener("dragover", (e) => {
          e.preventDefault();
        });
      });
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
      <div className="swim-lane min-h-[500px] pb-1">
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
