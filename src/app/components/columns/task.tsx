import React from "react";

function Task({ task }) {
  const completedSubtasks = task.subtasks.reduce((acc, subtask) => {
    return acc + (subtask.isCompleted ? 1 : 0);
  }, 0);

  const totalSubtasks = task.subtasks.length;

  //   console.log("task", task);

  return (
    <div
      className="my-6 w-[280px] cursor-pointer rounded-lg bg-white p-4 drop-shadow-md transition-all duration-200 ease-in-out hover:bg-[#f7f8fa] hover:shadow-lg"
      key={task.title}
    >
      <p className="font-bold">{task.title}</p>
      <div className="flex items-center justify-between">
        <p className="text-[#828fa3]">{`${completedSubtasks} of ${totalSubtasks} subtasks`}</p>
        <div className="flex">
          <div className="h-4 w-4 rounded-full bg-[#f7f8fa]"></div>
          <div className="ml-2 h-4 w-4 rounded-full bg-[#f7f8fa]"></div>
          <div className="ml-2 h-4 w-4 rounded-full bg-[#f7f8fa]"></div>
        </div>
      </div>
    </div>
  );
}

export default Task;
