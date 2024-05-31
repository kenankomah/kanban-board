import {
  MouseEventHandler,
  useContext,
  useEffect,
  useRef,
  useState,
  MouseEvent,
} from "react";
import { ProjectsData } from "../layout";
import { ProjectsType } from "../types";

function DropdownMenu({
  taskMover,
  selectedColumnName,
  setSelectedColumnName,
  setSelectedColumnIndex,
}: {
  taskMover?: MouseEventHandler<HTMLDivElement>;
  selectedColumnName: string;
  setSelectedColumnName: Function;
  setSelectedColumnIndex?: Function;
}) {
  const {
    projects,
    boardIndex,
  }: { projects: ProjectsType; boardIndex: number; setProjects: Function } =
    useContext(ProjectsData);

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

  function menuState(e: MouseEvent<HTMLDivElement>) {
    setIsMenuOpen(!isMenuOpen);

    const target = e.target as HTMLDivElement;
    if (target.nodeName === "LI") {
      const textContent = target.textContent as string;
      setSelectedColumnName(textContent);
      setIsMenuOpen(false);
    }

    if (taskMover) {
      taskMover(e);
    }

    if (setSelectedColumnIndex) {
      const columnIndex = (e.target as HTMLDivElement).dataset.index;
      setSelectedColumnIndex(Number(columnIndex));
    }
  }

  return (
    <div
      onClick={menuState}
      className="relative mb-7 inline-block w-full text-sm"
    >
      <button className="dropdown-button relative flex h-10 w-full cursor-pointer items-center justify-between rounded border border-slate-300 bg-white px-5 py-3 text-left text-black dark:text-white">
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
        className={`${menuClass} absolute top-12 z-10 w-full rounded-[5px] bg-menuBackground text-greyText`}
      >
        {columns.map((column, index) => (
          <li
            key={column?.name}
            data-index={index}
            className="cursor-pointer p-2 pl-3 first:rounded-t-[5px] last:rounded-b-[5px] hover:bg-menuHover hover:font-medium hover:text-mainPurple"
          >
            {column?.name}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default DropdownMenu;
