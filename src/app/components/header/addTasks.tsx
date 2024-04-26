import React, {
  MouseEventHandler,
  MouseEvent,
  useContext,
  useEffect,
  useState,
  useRef,
  use,
  ChangeEventHandler,
} from "react";
import { ProjectsData } from "../../layout";
import { ProjectsType, SubtaskType } from "../../types";

function Subtask({
  deleteSubTask,
  subtaskError,
}: {
  deleteSubTask: MouseEventHandler<HTMLDivElement>;
  subtaskError: boolean;
}) {
  // const [borderColour, setBorderColour] = useState("border-slate-300");

  const isFieldEmpty = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.currentTarget.value === "") {
      e.currentTarget.classList.add("border-red-500");
    } else {
      e.currentTarget.classList.remove("border-red-500");
    }

    // console.log("borderStyle: ", borderStyle);
  };
  return (
    <div
      onClick={deleteSubTask}
      className="mt-2 flex items-center justify-between"
    >
      <input
        className={`subtask mb-0 mt-1 h-10 w-[calc(100%-30px)] border p-3`}
        placeholder={"e.g Make coffee"}
        onChange={isFieldEmpty}
      />
      <div className="close flex h-10 cursor-pointer items-center justify-center">
        <div className="close h-4 w-4 bg-[url('/assets/icon-cross.svg')] bg-no-repeat"></div>
      </div>
    </div>
  );
}
function Subtasks() {
  const [subtasks, setSubtasks] = useState<string[]>([]);
  const [subtaskError, setSubtaskError] = useState(false);

  function highlightEmptyField() {
    const subtasksList = Array.from(
      document.querySelectorAll(":not(.hidden) > .subtask"),
    );

    subtasksList.forEach((subtask) => {
      const input = subtask as HTMLInputElement;
      if (input.value === "") {
        input.classList.add("border-red-500");
      } else {
        input.classList.remove("border-red-500");
      }
    });
    // const borderStyle =
    //   e.currentTarget.value === "" ? "border-red-500" : "border-slate-300";
    // e.currentTarget.classList.add(borderStyle);
  }

  function anyFieldEmpty() {
    const subtasksList = Array.from(
      document.querySelectorAll(":not(.hidden) > .subtask"),
    );
    return subtasksList.some((subtask) => {
      return (subtask as HTMLInputElement).value === "";
    });
  }

  // useEffect(() => {
  //   setSubtaskError(inputRef.current?.value === "");
  //   console.log("subtasks: ", subtasks);
  // }, [subtasks]);

  // const inputRef = useRef<HTMLInputElement>(null);

  const addSubTask = () => {
    // setSubtaskError(inputRef.current?.value === "");
    highlightEmptyField();
    if (!anyFieldEmpty()) {
      setSubtasks([...subtasks, ""]);
      return;
    }
  };

  const deleteSubTask = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLDivElement;

    if (target.classList.contains("close")) {
      const currentTarget = e.currentTarget as HTMLDivElement;
      currentTarget.classList.add("hidden");
    }
  };

  // const inputBorderColour =
  //   inputRef.current?.value === "" ? "border-red-500" : "border-slate-300";

  // const inputBorderColour = subtaskError
  //   ? "border-red-500"
  //   : "border-slate-300";

  // const isFieldEmpty = (e: React.ChangeEvent<HTMLInputElement>) => {
  //   // console.log("e: ", e.currentTarget.value);
  //   const borderStyle =
  //     e.currentTarget.value === "" ? "border-red-500" : "border-slate-300";
  //   e.currentTarget.classList.add(borderStyle);
  //   setSubtaskError(e.currentTarget.value === "");
  // };
  return (
    <>
      <p className="mt-4">Subtasks</p>
      <div className="max-h-[120px] overflow-auto" id="subtasks">
        {subtasks?.map((subtask, index) => (
          <Subtask
            key={index}
            deleteSubTask={deleteSubTask}
            subtaskError={subtaskError}
          />
          // isFieldEmpty={isFieldEmpty}
          // inputRef={inputRef}
          // <div
          //   onClick={deleteSubTask}
          //   className="mt-2 flex items-center justify-between"
          //   key={index}
          // >
          //   <input
          //     className={`subtask mb-0 mt-1 h-10 w-[calc(100%-30px)] border p-3`}
          //     placeholder={"e.g Make coffee"}
          //     onChange={isFieldEmpty}
          //     ref={inputRef}
          //   />
          //   <div className="close flex h-10 cursor-pointer items-center justify-center">
          //     <div className="close h-4 w-4 bg-[url('/assets/icon-cross.svg')] bg-no-repeat"></div>
          //   </div>
          // </div>
        ))}
      </div>

      <button
        onClick={addSubTask}
        className="mb-5 mt-3 h-10 w-full rounded-full bg-modalButton font-medium text-mainPurple hover:bg-modalButtonHover"
      >
        +Add New Subtask
      </button>
    </>
  );
}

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

  useEffect(() => {
    document.querySelector("#modal-content")?.addEventListener("click", (e) => {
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
      document.querySelectorAll(":not(.hidden) > .subtask"),
    );
    return subtasksList.map((subtask) => {
      return {
        title: (subtask as HTMLInputElement).value,
        isCompleted: false,
      };
    });
  }

  const addTask = () => {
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
        onChange={(e) => setTaskTitle(e.target.value)}
      />

      <p>Description</p>
      <textarea
        placeholder="e.g It's always good to take a break. Tis 15 minute break will recharge the batteries a little."
        className="mt-2 h-[112px] max-h-[112px] w-full border border-slate-300 p-3"
        onChange={(e) => setTaskDescription(e.target.value)}
      ></textarea>
      <Subtasks />
      <p className="mb-2">Status</p>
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
