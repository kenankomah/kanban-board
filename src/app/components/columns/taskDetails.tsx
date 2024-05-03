import { TaskType } from "../../types";
import React, { useState } from "react";
import { completedSubtasks } from "./utils";
import Menu from "../menu";

function TaskDetails({ task }: { task: TaskType }) {
  const [selectedColumn, setSelectedColumn] = useState("");
  const [selectedColumnIndex, setSelectedColumnIndex] = useState<number>(0);
  const subtasks = task.subtasks;
  return (
    <div className="relative w-[480px] bg-slate-50 p-6">
      <div className="flex justify-between">
        <h2 className="text-lg font-bold"> {task.title}</h2>
        <div className="bg-ellipsis h-5 w-3 cursor-pointer bg-center bg-no-repeat"></div>
      </div>

      <p className="text-medium-text mt-2 text-greyText">{task.description}</p>
      <div className="mt-4 flex items-center">
        <p className="text-medium-text font-medium text-greyText">
          subtasks ({completedSubtasks(task)} of {task.subtasks.length})
        </p>
      </div>

      <ul className="mt-2">
        {subtasks.map((subtask, index) => {
          //   const s
          const titleClass = subtask.isCompleted ? "line-through" : "";
          const checkBoxClass = subtask.isCompleted
            ? "bg-check bg-mainPurple bg-center bg-no-repeat border-none"
            : "bg-white";

          return (
            <li
              key={index}
              className="bg-lightBlue mt-2 flex cursor-pointer items-center p-3"
            >
              <div
                className={`box-border h-4 w-4 border border-slate-300 ${checkBoxClass}`}
              ></div>
              <p className={`text-medium-text ml-2 ${titleClass}`}>
                {subtask.title}
              </p>
            </li>
          );
        })}
      </ul>
      <Menu
        selectedColumn={selectedColumn}
        setSelectedColumn={setSelectedColumn}
        setSelectedColumnIndex={setSelectedColumnIndex}
      />
    </div>
  );
}

export default TaskDetails;
