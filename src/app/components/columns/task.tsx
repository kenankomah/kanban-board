import React from "react";
import { TaskType } from "../../types";
import { SubtaskType } from "../../types";

function Task({ task }: { task: TaskType }) {
  const completedSubtasks = task.subtasks.reduce(
    (acc: number, subtask: SubtaskType) => {
      return acc + (subtask.isCompleted ? 1 : 0);
    },
    0,
  );

  const totalSubtasks = task.subtasks.length;

  //   console.log("task", task);

  return (
    <div
      className="hover:text-m my-6 cursor-pointer rounded-lg bg-white p-4 font-bold  drop-shadow-md transition-all duration-200 ease-in-out hover:text-mainPurple hover:shadow-lg"
      key={task.title}
    >
      <p className="text-[15px]">{task.title}</p>
      <div className="flex items-center justify-between">
        <p className="mt-1 text-xs text-greyText">{`${completedSubtasks} of ${totalSubtasks} subtasks`}</p>
      </div>
    </div>
  );
}

export default Task;
