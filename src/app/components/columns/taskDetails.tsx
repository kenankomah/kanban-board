import { TaskType } from "../../types";
import React from "react";
import { completedSubtasks } from "./utils";

function TaskDetails({ task }: { task: TaskType }) {
  return (
    <div className="relative w-[480px] bg-slate-50 p-6">
      <div className="flex justify-between">
        <h2 className="text-lg font-bold"> {task.title}</h2>
        <div className="bg-ellipsis h-5 w-3 bg-center bg-no-repeat"></div>
      </div>

      <p className="text-medium-text mt-2 text-greyText">{task.description}</p>
      <div className="mt-4 flex items-center">
        <p className="text-medium-text font-medium text-greyText">
          subtasks ({completedSubtasks(task)} of {task.subtasks.length})
        </p>
      </div>
    </div>
  );
}

export default TaskDetails;
