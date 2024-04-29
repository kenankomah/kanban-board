import { TaskType } from "../../types";
import React from "react";

function TaskDetails({ task }: { task: TaskType }) {
  return (
    <div className="relative h-[100px] w-[100px] bg-slate-50 ">
      <p className=""> {task.title}</p>
    </div>
  );
}

export default TaskDetails;
