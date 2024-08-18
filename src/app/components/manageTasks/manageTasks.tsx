import React, { useContext, useState, useRef } from "react";
import { ProjectsData } from "../../layout";
import { ButtonProps, ProjectsType, TaskType } from "../../types";
import {
  checkIfSubItemsEmpty,
  highlightEmptyField,
  isFieldEmpty,
} from "../utils";

import Subtasks from "./subtasks";
import DropdownMenu from "../dropdownMenu";
import CustomButton from "../customButton";

//use an interface to define the props that the component will receive
function ManageTasks({
  show,
  editMode,
  taskIndex = 0,
  columnIndex = 0,
  task,
}: {
  show: Function;
  editMode?: boolean;
  taskIndex?: number;
  columnIndex?: number;
  task?: TaskType;
}) {
  const {
    projects,
    setProjects,
    boardIndex,
  }: { projects: ProjectsType; setProjects: Function; boardIndex: number } =
    useContext(ProjectsData);
  const initialColumnName = task?.status || "";

  const status = projects.boards[boardIndex].columns[columnIndex].name;
  const [selectedColumnName, setSelectedColumnName] = useState(status);
  const [selectedColumnIndex, setSelectedColumnIndex] = useState<number>(0);
  const [taskTitle, setTaskTitle] = useState(task?.title || "");
  const [taskDescription, setTaskDescription] = useState(
    task?.description || "",
  );

  const modalContent = useRef<HTMLDivElement>(null);
  const errorMessage = useRef<HTMLParagraphElement>(null);

  const columns = projects.boards[boardIndex].columns;

  function getSubtasks() {
    const subtasksList = Array.from(
      modalContent.current?.querySelectorAll(":not(.hidden) > .subtask") || [],
    );

    return subtasksList.map((subtask) => {
      return {
        title: (subtask as HTMLInputElement).value,
        isCompleted:
          (subtask as HTMLInputElement).dataset.complete === "true"
            ? true
            : false,
      };
    });
  }

  const SubItemsFilled = () => {
    const isTitleEmpty = taskTitle === "";
    const content = modalContent.current;
    highlightEmptyField(modalContent);

    if (isTitleEmpty) {
      content
        ?.querySelector("#taskTitle + .titleError")
        ?.classList.remove("hidden");

      content?.querySelector("#taskTitle")?.classList.add("!border-red-500");
      content
        ?.querySelector("#taskTitle")
        ?.classList.add("focus:outline-red-500");
    }
  };

  const addTask = () => {
    const isTitleEmpty = taskTitle === "";
    const content = modalContent.current;

    if (!checkIfSubItemsEmpty(modalContent) && !isTitleEmpty) {
      const subtasksList = getSubtasks().filter(
        (subtask) => subtask.title !== "",
      );

      const defaultColumn = columns[0]?.name;
      const column = selectedColumnName.length
        ? selectedColumnName
        : defaultColumn;

      const newTask = {
        title: taskTitle,
        description: taskDescription,
        status: column,
        subtasks: subtasksList,
      };

      const updatedProjects = { ...projects };
      const tasks =
        updatedProjects.boards[boardIndex].columns[selectedColumnIndex].tasks;
      tasks.push(newTask);
      setProjects(updatedProjects);
      show(false);
      content?.querySelector("#taskTitle")?.classList.remove("!border-red-500");
    } else {
      SubItemsFilled();
    }
  };

  const editTask = () => {
    const isTitleEmpty = taskTitle === "";
    const content = modalContent.current;

    if (!checkIfSubItemsEmpty(modalContent) && !isTitleEmpty) {
      const updatedProjects = { ...projects };
      const editedTask =
        updatedProjects.boards[boardIndex].columns[columnIndex].tasks[
          taskIndex
        ];

      editedTask.title = taskTitle;
      editedTask.description = taskDescription;
      editedTask.status = selectedColumnName;
      editedTask.subtasks = getSubtasks();

      if (initialColumnName !== selectedColumnName) {
        const startingColumn =
          updatedProjects.boards[boardIndex].columns[columnIndex].tasks;

        const destinationColumn =
          updatedProjects.boards[boardIndex].columns[selectedColumnIndex].tasks;

        startingColumn.splice(taskIndex, 1);
        destinationColumn.push(editedTask);
      }

      setProjects(updatedProjects);
      show(false);
    } else {
      SubItemsFilled();
    }
  };

  const modalTitle = editMode ? "Edit Task" : "Add New Task";
  const buttonLabel = editMode ? "Save Changes" : "Create Task";
  const buttonFunction = editMode ? editTask : addTask;

  const buttonProps: ButtonProps = {
    onClick: buttonFunction,
    label: buttonLabel,
    bgColor: "bg-mainPurple",
    labelColor: "text-white",
    bgColorHover: "bg-mainPurpleHover",
  };

  return (
    <div
      className="relative max-h-[800px] w-[480px] cursor-auto rounded-[5px] bg-slate-50 p-7"
      id="modal-content"
      ref={modalContent}
    >
      <h2 className="text-modal-header font-bold">{modalTitle}</h2>
      <p className="mt-3 text-medium-text font-medium text-greyText">Title</p>
      <input
        name="title"
        className="relative z-10 mb-5 mt-2 h-10 w-full rounded border border-slate-300 bg-transparent p-3 placeholder:text-medium-text placeholder:text-placeholder"
        placeholder="e.g Take coffee break"
        onChange={(e) => {
          setTaskTitle(e.target.value);
          isFieldEmpty(e, errorMessage);
        }}
        value={taskTitle}
        id="taskTitle"
      />
      <p
        ref={errorMessage}
        className={`titleError absolute right-10 top-[107px] hidden text-medium-text text-red-500`}
      >
        Can&apos;t be empty
      </p>

      <p className="text-medium-text font-medium text-greyText">
        Description (optional)
      </p>
      <textarea
        placeholder="e.g It's always good to take a break. Tis 15 minute break will recharge the batteries a little."
        className="mt-2 h-[112px] max-h-[112px] w-full rounded border border-slate-300 p-3 text-medium-text placeholder:text-placeholder"
        onChange={(e) => setTaskDescription(e.target.value)}
        value={taskDescription}
      ></textarea>
      <Subtasks subtasksList={task?.subtasks} />
      <p className="mb-2 text-medium-text font-medium text-greyText">Status</p>
      <DropdownMenu
        selectedColumnName={selectedColumnName}
        setSelectedColumnName={setSelectedColumnName}
        setSelectedColumnIndex={setSelectedColumnIndex}
      />
      <CustomButton {...buttonProps} />
    </div>
  );
}

export default ManageTasks;
