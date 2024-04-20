import React, { useContext, useEffect, useState } from "react";
import { ProjectsData } from "../../layout";
import { ProjectsType } from "../../types";

function AddTasks() {
  const {
    projects,
    setProjects,
    boardIndex,
  }: { projects: ProjectsType; setProjects: Function; boardIndex: number } =
    useContext(ProjectsData);

  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [selectedColumn, setSelectedColumn] = useState("");
  const [selectedColumnIndex, setSelectedColumnIndex] = useState<number>(0);

  useEffect(() => {
    document.querySelector("#modal-content")?.addEventListener("click", (e) => {
      const target = e.target as HTMLDivElement;

      document.querySelector("html")?.addEventListener("click", (e) => {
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
    });
  }, []);

  const columns = projects.boards[boardIndex].columns;

  const addTask = () => {
    const newTask = {
      title: "New Task",
      description: "",
      status: "Todo",
      subtasks: [],
    };

    const updatedProjects = { ...projects };
    const tasks =
      updatedProjects.boards[boardIndex].columns[selectedColumnIndex].tasks;
    tasks.push(newTask);
    setProjects(updatedProjects);
  };

  function menuSate(e: React.MouseEvent<HTMLDivElement>) {
    setIsMenuOpen(!isMenuOpen);

    const columnIndex = (e.target as HTMLDivElement).dataset.index;
    setSelectedColumnIndex(Number(columnIndex));

    const target = e.target as HTMLDivElement;
    if (target.nodeName === "LI") {
      const textContent = target.textContent as string;
      setSelectedColumn(textContent);
      setIsMenuOpen(false);
    }

    console.log("nodeName", target.nodeName, target.nodeName === "BUTTON");
  }

  const dropdownClassBase =
    "dropdown-content bg-white rounded text-black absolute w-full z-10 drop-shadow-md top-16 dark:bg-headerDark dark:text-white";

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
      className="relative h-[700px] w-[480px] cursor-auto bg-slate-50 p-7"
      id="modal-content"
    >
      <h2 className="font-bold">Add New Task</h2>
      <p className="mt-3">Task Title</p>
      <input
        name="title"
        className="mb-5 mt-2 h-10 w-full border border-slate-300 p-3"
        placeholder="e.g Take coffee break"
      />

      <p>Description</p>
      <textarea
        placeholder="e.g It's always good to take a break. Tis 15 minute break will recharge the batteries a little."
        className="mt-2 h-[112px] max-h-[112px] w-full border border-slate-300 p-3"
      ></textarea>
      <p className="mt-4">Subtasks</p>
      <input
        className="mb-2 mt-2 h-10 w-full border border-slate-300 p-3"
        placeholder="e.g Make coffee"
      />
      <input
        className="mb-4 mt-2 h-10 w-full border border-slate-300 p-3"
        placeholder="e.g Drink coffee and smile"
      />

      <button className="bg-modalButton mb-5 h-10 w-full rounded-full font-medium text-mainPurple">
        +Add New Subtask
      </button>

      <p className="mb-2">Status</p>
      <div onClick={menuSate} className="relative inline-block w-full text-sm">
        <button className="dropdown-button relative flex h-10 w-full cursor-pointer items-center justify-between rounded border border-slate-300 bg-white px-5 py-3 text-left text-black   dark:text-white">
          <p className="selectedColumn">
            {selectedColumn || columns[0]?.name}{" "}
          </p>
          <div
            className={
              "bg-chevron no-repeat bg-[left_1px_top_1px]" + chevronClass
            }
            style={chevronStyles}
          ></div>
        </button>

        <ul className={menuClass}>
          {columns.map((column, index) => (
            <li
              key={column?.name}
              data-index={index}
              className="cursor-pointer"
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
