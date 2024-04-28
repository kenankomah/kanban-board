import React, {
  MouseEventHandler,
  MouseEvent,
  useContext,
  useEffect,
  useState,
  useRef,
  RefObject,
  ChangeEvent,
} from "react";
import { ProjectsData } from "../../layout";
import { ProjectsType, SubtaskType } from "../../types";

const subtasksList = (tasksContainer: RefObject<HTMLDivElement>) => {
  return Array.from(
    tasksContainer.current?.querySelectorAll(":not(.hidden) > .subtask") || [],
  );
};
//change name of input to something different to tasksContainer///////////////////////////////////////////////////////////
function highlightEmptyField(tasksContainer: RefObject<HTMLDivElement>) {
  subtasksList(tasksContainer).forEach((subtask, index) => {
    const input = subtask as HTMLInputElement;
    if (input.value === "") {
      input.classList.add("!border-red-500");
      input.classList.add("focus:outline-red-500");
      tasksContainer.current
        ?.querySelectorAll(":not(.hidden) > .errorMessage")
        [index]?.classList.remove("hidden");
    } else {
      input.classList.remove("!border-red-500");
      input.classList.remove("focus:outline-red-500");
      tasksContainer.current
        ?.querySelectorAll(":not(.hidden) > .errorMessage")
        [index]?.classList.add("hidden");
    }
  });
}

function anyFieldEmpty(tasksContainer: RefObject<HTMLDivElement>) {
  return subtasksList(tasksContainer).some((subtask) => {
    return (subtask as HTMLInputElement).value === "";
  });
}

const isFieldEmpty = (
  e: ChangeEvent<HTMLInputElement>,
  errorMessage: RefObject<HTMLParagraphElement>,
) => {
  const input = e.currentTarget;
  if (input.value === "") {
    input.classList.add("!border-red-500");
    input.classList.add("focus:outline-red-500");
    errorMessage.current?.classList.remove("hidden");
  } else {
    input.classList.remove("!border-red-500");
    input.classList.remove("focus:outline-red-500");
    errorMessage.current?.classList.add("hidden");
  }
};

function Subtask({
  deleteSubTask,
}: {
  deleteSubTask: MouseEventHandler<HTMLDivElement>;
}) {
  const errorMessage = useRef<HTMLParagraphElement>(null);

  return (
    <div
      onClick={deleteSubTask}
      className="relative mt-2 flex items-center justify-between"
    >
      <input
        className={`subtask z-10 mb-0 mt-1 h-10 w-[calc(100%-30px)] border border-slate-300 bg-transparent p-3`}
        placeholder={"e.g Make coffee"}
        onChange={(e) => isFieldEmpty(e, errorMessage)}
      />
      <p
        ref={errorMessage}
        className={`errorMessage absolute right-10 hidden text-red-500`}
      >
        Can&apos;t be empty
      </p>
      <div className="close flex h-10 cursor-pointer items-center justify-center">
        <div className="close h-4 w-4 bg-[url('/assets/icon-cross.svg')] bg-no-repeat"></div>
      </div>
    </div>
  );
}
function Subtasks() {
  const [subtasks, setSubtasks] = useState<string[]>([]);
  const tasksContainer = useRef<HTMLDivElement>(null);

  const addSubTask = () => {
    const numberOfSubtasks = document.querySelectorAll(".subtask").length;
    setTimeout(() => {
      if (numberOfSubtasks) {
        document
          .querySelectorAll(".subtask")
          [numberOfSubtasks - 1].scrollIntoView();
      }
    }, 0);

    highlightEmptyField(tasksContainer);
    if (!anyFieldEmpty(tasksContainer)) {
      setSubtasks([...subtasks, ""]);
      return;
    }
  };

  const removeSubTask = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLDivElement;

    if (target.classList.contains("close")) {
      const currentTarget = e.currentTarget as HTMLDivElement;
      currentTarget.classList.add("hidden");
    }
  };

  return (
    <>
      <p className="mt-4">Subtasks</p>
      <div
        ref={tasksContainer}
        className="max-h-[120px] overflow-auto"
        id="subtasks"
      >
        {subtasks?.map((subtask, index) => (
          <Subtask key={index} deleteSubTask={removeSubTask} />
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
    //change name of function from anyFieldEmpty to checkIfSubtasksEmpty/////////////////////////////////////////////////////////////////
    if (!anyFieldEmpty(modalContent) && !isTitleEmpty) {
      console.log("test");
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
      //console.log("isTitleEmpty", isTitleEmpty);
      if (isTitleEmpty) {
        console.log("isTitleEmpty", isTitleEmpty);
        content
          ?.querySelector("#taskTitle + .titleError")
          ?.classList.remove("hidden");

        content?.querySelector("#taskTitle")?.classList.add("!border-red-500");
      }
      // content
      //   ?.querySelector("#subtasks .errorMessage")
      //   ?.classList.remove("hidden");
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
      ref={modalContent}
    >
      <h2 className="font-bold">Add New Task</h2>
      <p className="mt-3">Task Title</p>
      <input
        name="title"
        className="transparent mb-5 mt-2 h-10 w-full border border-slate-300 p-3"
        placeholder="e.g Take coffee break"
        onChange={(e) => {
          setTaskTitle(e.target.value);
          isFieldEmpty(e, errorMessage);
        }}
        id="taskTitle"
      />
      <p
        ref={errorMessage}
        className={`titleError absolute right-10 top-[103px] hidden text-red-500`}
      >
        Can&apos;t be empty
      </p>

      <p>Description (optional)</p>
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
