import React from "react";

function Task({ task }) {
  const completedSubtasks = task.subtasks.reduce((acc, subtask) => {
    return acc + (subtask.isCompleted ? 1 : 0);
  }, 0);

  const totalSubtasks = task.subtasks.length;

  //   console.log("task", task);

  return (
    <div
      className="text-greyText my-6 w-[280px] cursor-pointer rounded-lg bg-white p-4 font-bold drop-shadow-md transition-all duration-200 ease-in-out hover:bg-[#f7f8fa] hover:shadow-lg"
      key={task.title}
    >
      <p className="text-[15px] text-black">{task.title}</p>
      <div className="flex items-center justify-between">
        <p className="mt-1 text-xs">{`${completedSubtasks} of ${totalSubtasks} subtasks`}</p>
      </div>
    </div>
  );
}

export default Task;
