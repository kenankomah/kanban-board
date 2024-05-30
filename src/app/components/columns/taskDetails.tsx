import { ProjectsType, TaskType } from "../../types";
import React, { use, useContext, useEffect, useState } from "react";
import { completedSubtasks } from "./utils";
import { ProjectsData } from "../../layout";
import TaskDetailsMenu from "./taskDetailsMenu";
import KebabMenuList from "../kebabMenuList";

//use an interface to define the props that the component will receive
function TaskDetails({
  task,
  taskIndex,
  columnIndex,
  setIsModalOpen,
  setOpenEditModal,
  setOpenDeleteModal,
}: {
  task: TaskType;
  taskIndex: number;
  columnIndex: number;
  setIsModalOpen: Function;
  setOpenEditModal: Function;
  setOpenDeleteModal: Function;
}) {
  const {
    projects,
    setProjects,
    boardIndex,
  }: { setProjects: Function; projects: ProjectsType; boardIndex: number } =
    useContext(ProjectsData);

  const [showKebabMenu, setShowKebabMenu] = useState(false);

  const subtasks = task.subtasks;

  const toggleSubtask = (subTaskIndex: number) => {
    const updatedProjects = { ...projects };
    const subTask =
      updatedProjects.boards[boardIndex].columns[columnIndex].tasks[taskIndex]
        .subtasks[subTaskIndex];

    subTask.isCompleted = !subTask.isCompleted;
    setProjects(updatedProjects);
  };

  return (
    <div className="relative max-h-[800px] w-[480px] rounded-[5px] bg-slate-50 p-6">
      <div className="flex justify-between">
        <h2 className="max-h-16 w-[calc(100%-15px)] overflow-auto text-lg font-bold">
          {task.title}
        </h2>
        <div
          onClick={() => setShowKebabMenu(!showKebabMenu)}
          className="h-5 w-3 cursor-pointer bg-ellipsis bg-center bg-no-repeat"
        ></div>
        {showKebabMenu && (
          <div className="absolute right-[-50px] top-16">
            <KebabMenuList
              edit={"Edit Task"}
              remove={"Delete task"}
              setOpenEditModal={setOpenEditModal}
              setOpenDeleteModal={setOpenDeleteModal}
              setIsModalOpen={setIsModalOpen}
            />
          </div>
        )}
      </div>

      <p className="mt-2 max-h-40 overflow-auto text-medium-text text-greyText">
        {task.description}
      </p>
      <div className="mt-4 flex items-center">
        <p className="text-medium-text font-medium text-greyText">
          Subtasks ({completedSubtasks(task)} of {subtasks.length})
        </p>
      </div>

      <ul className="mt-2 flex max-h-[220px] flex-col items-center overflow-auto">
        {subtasks.map((subtask, index) => {
          const titleClass = subtask.isCompleted
            ? "line-through text-greyText font-medium"
            : "";
          const checkBoxClass = subtask.isCompleted
            ? "bg-check bg-mainPurple bg-center bg-no-repeat border-none"
            : "bg-white";

          return (
            <li
              key={index}
              className="mt-2 flex w-[calc(100%-10px)] cursor-pointer items-center bg-lightBlue p-3 hover:bg-modalButtonHover"
              onClick={(event: React.MouseEvent<HTMLLIElement, MouseEvent>) =>
                toggleSubtask(index)
              }
            >
              <div
                className={`box-border h-4 w-4 min-w-4 border border-slate-300 font-medium ${checkBoxClass}`}
              ></div>
              <p className={`ml-2 text-medium-text font-bold ${titleClass}`}>
                {subtask.title}
              </p>
            </li>
          );
        })}
      </ul>
      <p className="mb-2 mt-5 text-medium-text font-medium text-greyText">
        Current Status
      </p>
      <TaskDetailsMenu columnIndex={columnIndex} task={task} />
    </div>
  );
}

export default TaskDetails;
