import React, {
  useState,
  MouseEvent,
  useEffect,
  useRef,
  useContext,
} from "react";
import { ProjectsType, TaskType } from "../types";
import { ProjectsData } from "../layout";
function Menu({ columnIndex, task }: { columnIndex: number; task: TaskType }) {
  const {
    projects,
    boardIndex,
    setProjects,
  }: { projects: ProjectsType; boardIndex: number; setProjects: Function } =
    useContext(ProjectsData);

  const status = projects.boards[boardIndex].columns[columnIndex].name;
  const [selectedColumnName, setSelectedColumnName] = useState(status);
  const menu = useRef<HTMLDivElement>(null);
  const columns = projects.boards[boardIndex].columns;

  useEffect(() => {
    menu.current?.addEventListener("click", (e) => {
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

  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const menuClass = isMenuOpen ? "dropdown-content" : "dropdown-content hidden";
  const chevronClassBase =
    "chevron_container bg-no-repeat relative h-2.5 transition duration-100 w-3";

  const chevronClass = isMenuOpen
    ? `${chevronClassBase} rotate-180`
    : chevronClassBase;

  function menuSate(e: MouseEvent<HTMLDivElement>) {
    setIsMenuOpen(!isMenuOpen);
    const menuColumnIndex =
      (e.target as HTMLDivElement).dataset.index || columnIndex;
    const updatedProjects = { ...projects };

    const tasks =
      updatedProjects.boards[boardIndex].columns[Number(menuColumnIndex)].tasks;

    const startingColumn =
      updatedProjects.boards[boardIndex].columns[columnIndex].tasks;

    const taskIndex = startingColumn.findIndex((t) => t.title === task.title);

    if (columnIndex !== Number(menuColumnIndex)) {
      tasks.push(task);
      startingColumn.splice(taskIndex, 1);
      setProjects(updatedProjects);
    }

    const target = e.target as HTMLDivElement;
    if (target.nodeName === "LI") {
      const textContent = target.textContent as string;
      setSelectedColumnName(textContent);
      setIsMenuOpen(false);
    }
  }

  return (
    <div onClick={menuSate} className="relative inline-block w-full text-sm">
      <button className="dropdown-button relative flex h-10 w-full cursor-pointer items-center justify-between rounded border border-slate-300 bg-white px-5 py-3 text-left text-black   dark:text-white">
        <p className="selectedColumn">
          {selectedColumnName || columns[0]?.name}
        </p>
        <div
          className={
            "no-repeat bg-chevron bg-[length:12px] bg-[left_1px_top_1px] " +
            chevronClass
          }
          style={{ backgroundPositionY: "1.8px" }}
        ></div>
      </button>

      <ul
        className={`${menuClass} absolute top-12 z-10 w-full rounded-[5px] bg-[#f1f3f9] text-greyText`}
      >
        {columns.map((column, index) => (
          <li
            key={column?.name}
            data-index={index}
            className="cursor-pointer p-2 pl-3 first:rounded-t-[5px] last:rounded-b-[5px] hover:bg-lightBlue hover:font-medium hover:text-mainPurple"
          >
            {column?.name}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default Menu;
