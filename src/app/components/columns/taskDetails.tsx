import { ProjectsType, TaskType } from "../../types";
import React, { use, useContext, useEffect, useState } from "react";
import { completedSubtasks } from "./utils";
import { ProjectsData } from "../../layout";
import TaskDetailsMenu from "../taskDetailsMenu";

function TaskDetails({
  task,
  index,
  columnIndex,
}: {
  task: TaskType;
  index: number;
  columnIndex: number;
}) {
  const {
    projects,
    setProjects,
    boardIndex,
  }: { setProjects: Function; projects: ProjectsType; boardIndex: number } =
    useContext(ProjectsData);

  // const status = projects.boards[boardIndex].columns[columnIndex].name;

  // const [selectedColumnName, setSelectedColumnName] = useState(status);
  // const [selectedColumnIndexOnMenu, setSelectedColumnIndexOnMenu] =
  //   useState<number>(columnIndex);
  const subtasks = task.subtasks;
  // console.log("test");

  // useEffect(() => {
  //   // setSelectedColumnIndexOnMenu(columnIndex);const tasks =
  //   const updatedProjects = { ...projects };
  //   // updatedProjects.boards[boardIndex].columns[selectedColumnIndexOnMenu].tasks;
  //   const tasks =
  //     updatedProjects.boards[boardIndex].columns[selectedColumnIndexOnMenu]
  //       .tasks;
  //   tasks.push(task);
  //   // console.log(tasks);
  //   setProjects(updatedProjects);
  // }, []);

  const toggleSubtask = (subTaskIndex: number) => {
    const updatedProjects = { ...projects };
    const subTask =
      updatedProjects.boards[boardIndex].columns[columnIndex].tasks[index]
        .subtasks[subTaskIndex];

    subTask.isCompleted = !subTask.isCompleted;
    setProjects(updatedProjects);
  };

  return (
    <div className="relative w-[480px] rounded-[5px] bg-slate-50 p-6">
      <div className="flex justify-between">
        <h2 className="text-lg font-bold"> {task.title}</h2>
        <div className="h-5 w-3 cursor-pointer bg-ellipsis bg-center bg-no-repeat"></div>
      </div>

      <p className="mt-2 text-medium-text text-greyText">{task.description}</p>
      <div className="mt-4 flex items-center">
        <p className="text-medium-text font-medium text-greyText">
          subtasks ({completedSubtasks(task)} of {subtasks.length})
        </p>
      </div>

      <ul className="mt-2">
        {subtasks.map((subtask, index) => {
          const titleClass = subtask.isCompleted ? "line-through" : "";
          const checkBoxClass = subtask.isCompleted
            ? "bg-check bg-mainPurple bg-center bg-no-repeat border-none"
            : "bg-white";

          return (
            <li
              key={index}
              className="mt-2 flex cursor-pointer items-center bg-lightBlue p-3 hover:bg-modalButtonHover"
              onClick={(event: React.MouseEvent<HTMLLIElement, MouseEvent>) =>
                toggleSubtask(index)
              }
            >
              <div
                className={`box-border h-4 w-4 min-w-4 border border-slate-300 ${checkBoxClass}`}
              ></div>
              <p className={`ml-2 text-medium-text ${titleClass}`}>
                {subtask.title}
              </p>
            </li>
          );
        })}
      </ul>
      <TaskDetailsMenu columnIndex={columnIndex} task={task} />
    </div>
  );
}

export default TaskDetails;
