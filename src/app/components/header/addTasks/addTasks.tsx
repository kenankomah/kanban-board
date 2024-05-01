import React, {
  MouseEvent,
  useContext,
  useEffect,
  useState,
  useRef,
} from "react";
import { ProjectsData } from "../../../layout";
import { ProjectsType } from "../../../types";
import {
  checkIfSubtasksEmpty,
  highlightEmptyField,
  isFieldEmpty,
} from "./utils";

import Subtasks from "./subtasks";

function AddTasks({ show }: { show: Function }) {
  const {
    projects,
    setProjects,
    boardIndex,
  }: { projects: ProjectsType; setProjects: Function; boardIndex: number } =
    useContext(ProjectsData);

  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [selectedColumn, setSelectedColumn] = useState("");
  const [selectedColumnIndex, setSelectedColumnIndex] = useState<number>(0);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDescription, setTaskDescription] = useState("");

  const modalContent = useRef<HTMLDivElement>(null);
  const errorMessage = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    modalContent.current?.addEventListener("click", (e) => {
      const target = e.target as HTMLElement;
      if (
        target?.classList.contains("dropdown-content") ||
        target?.classList.contains("dropdown-button") ||
        target?.classList.contains("chevron_container") ||
        target?.classList.contains("selectedColumn")
      )
        return;
      setIsMenuOpen(false);
    });
  }, []);

  const columns = projects.boards[boardIndex].columns;

  function getSubtasks() {
    const subtasksList = Array.from(
      modalContent.current?.querySelectorAll(":not(.hidden) > .subtask") || [],
    );

    return subtasksList.map((subtask) => {
      return {
        title: (subtask as HTMLInputElement).value,
        isCompleted: false,
      };
    });
  }

  const addTask = () => {
    const isTitleEmpty = taskTitle === "";
    const content = modalContent.current;
    if (!checkIfSubtasksEmpty(modalContent) && !isTitleEmpty) {
      const subtasksList = getSubtasks().filter(
        (subtask) => subtask.title !== "",
      );

      const defaultColumn = columns[0]?.name;
      const column = selectedColumn.length ? selectedColumn : defaultColumn;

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
    }
  };

  function menuSate(e: MouseEvent<HTMLDivElement>) {
    setIsMenuOpen(!isMenuOpen);

    const columnIndex = (e.target as HTMLDivElement).dataset.index;
    setSelectedColumnIndex(Number(columnIndex));

    const target = e.target as HTMLDivElement;
    if (target.nodeName === "LI") {
      const textContent = target.textContent as string;
      setSelectedColumn(textContent);
      setIsMenuOpen(false);
    }
  }

  const dropdownClassBase =
    "dropdown-content bg-white rounded text-greyText absolute w-full z-10 top-12 dark:bg-headerDark py-3";

  const menuClass = isMenuOpen
    ? dropdownClassBase
    : `${dropdownClassBase} hidden`;

  const chevronClassBase =
    "chevron_container bg-no-repeat relative h-2.5 transition duration-100 w-3";

  const chevronClass = isMenuOpen
    ? `${chevronClassBase} rotate-180`
    : chevronClassBase;

  const chevronStyles = {
    backgroundSize: "12px",
    backgroundPositionY: "1.8px",
  };

  return (
    <div
      className="relative h-[700px] w-[480px] cursor-auto rounded-[5px] bg-slate-50 p-7"
      id="modal-content"
      ref={modalContent}
    >
      <h2 className="text-modal-header font-bold">Add New Task</h2>
      <p className="text-medium-text mt-3 font-medium text-greyText">Title</p>
      <input
        name="title"
        className="placeholder:text-placeholder placeholder:text-medium-text relative z-10 mb-5 mt-2 h-10 w-full border border-slate-300 bg-transparent p-3"
        placeholder="e.g Take coffee break"
        onChange={(e) => {
          setTaskTitle(e.target.value);
          isFieldEmpty(e, errorMessage);
        }}
        id="taskTitle"
      />
      <p
        ref={errorMessage}
        className={`titleError text-medium-text absolute right-10 top-[107px] hidden text-red-500`}
      >
        Can&apos;t be empty
      </p>

      <p className="text-medium-text font-medium text-greyText">
        Description (optional)
      </p>
      <textarea
        placeholder="e.g It's always good to take a break. Tis 15 minute break will recharge the batteries a little."
        className="text-medium-text placeholder:text-placeholder mt-2 h-[112px] max-h-[112px] w-full border border-slate-300 p-3"
        onChange={(e) => setTaskDescription(e.target.value)}
      ></textarea>
      <Subtasks />
      <p className="text-medium-text mb-2 font-medium text-greyText">Status</p>
      <div onClick={menuSate} className="relative inline-block w-full text-sm">
        <button className="dropdown-button relative flex h-10 w-full cursor-pointer items-center justify-between rounded border border-slate-300 bg-white px-5 py-3 text-left text-black   dark:text-white">
          <p className="selectedColumn">{selectedColumn || columns[0]?.name}</p>
          <div
            className={
              "no-repeat bg-chevron bg-[left_1px_top_1px] " + chevronClass
            }
            style={chevronStyles}
          ></div>
        </button>

        <ul className={`${menuClass} bg-[#f1f3f9]`}>
          {columns.map((column, index) => (
            <li
              key={column?.name}
              data-index={index}
              className="cursor-pointer p-2 pl-3 hover:bg-onHover"
            >
              {column?.name}
            </li>
          ))}
        </ul>
      </div>
      <button
        className="mt-8 h-10 w-full rounded-full bg-mainPurple text-white hover:bg-mainPurpleHover"
        onClick={addTask}
      >
        Create Task
      </button>
    </div>
  );
}

export default AddTasks;
