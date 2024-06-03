import CustomButton from "../customButton";
import { BoardType, ButtonProps } from "../../types";
import Subtask from "../manageTasks/subtask";
import { useContext, useRef, useState } from "react";
import {
  checkIfSubtasksEmpty,
  highlightEmptyField,
  isFieldEmpty,
} from "../manageTasks/utils";
import { ProjectsData } from "../../layout";

function AddNewBoardModal({ setIsModalOpen }: { setIsModalOpen: Function }) {
  const [taskTitle, setTaskTitle] = useState("");
  const [subtasks, setSubtasks] = useState<string[]>([""]);

  const { projects, setProjects, setBoardIndex } = useContext(ProjectsData);

  const tasksContainer = useRef<HTMLDivElement>(null);

  const modalContent = useRef<HTMLDivElement>(null);
  const errorMessage = useRef<HTMLParagraphElement>(null);

  function getSubtasks() {
    const subtasksList = Array.from(
      modalContent.current?.querySelectorAll(":not(.hidden) > .subtask") || [],
    );

    return subtasksList.map((subtask) => {
      return (subtask as HTMLInputElement).value;
    });
  }

  const addBoard = () => {
    const isTitleEmpty = taskTitle === "";
    const content = modalContent.current;

    const createColumnsData = () => {
      return getSubtasks().map((subtask) => {
        return { name: subtask, tasks: [] };
      });
    };

    if (!isTitleEmpty && !checkIfSubtasksEmpty(modalContent)) {
      const newBoard: BoardType = {
        name: taskTitle,
        columns: createColumnsData(),
      };

      setProjects({
        ...projects,
        boards: [...projects.boards, newBoard],
      });

      setBoardIndex(projects.boards.length);
      setIsModalOpen(false);
    } else {
      if (isTitleEmpty) {
        content
          ?.querySelector("#taskTitle + .titleError")
          ?.classList.remove("hidden");

        content?.querySelector("#taskTitle")?.classList.add("!border-red-500");
        content
          ?.querySelector("#taskTitle")
          ?.classList.add("focus:outline-red-500");
      }

      if (checkIfSubtasksEmpty(modalContent)) {
        highlightEmptyField(modalContent);
      }
    }
  };

  const addColumn = () => {
    const content = modalContent.current;

    highlightEmptyField(tasksContainer);
    if (!checkIfSubtasksEmpty(modalContent)) {
      setSubtasks([...subtasks, ""]);
      content?.querySelector("#taskTitle")?.classList.remove("!border-red-500");
    }
  };

  const addBoardButtonProps: ButtonProps = {
    onClick: addBoard,
    label: "Add New Board",
    bgColor: "bg-mainPurple",
    labelColor: "text-white",
    bgColorHover: "bg-mainPurpleHover",
  };

  const addColumnButtonProps: ButtonProps = {
    onClick: addColumn,
    label: "+Add New Column",
    bgColor: "bg-modalButton",
    labelColor: "text-mainPurple",
    bgColorHover: "bg-modalButtonHover",
  };

  const removeSubTask = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLDivElement;

    if (target.classList.contains("close")) {
      const currentTarget = e.currentTarget as HTMLDivElement;
      currentTarget.classList.add("hidden");
    }
  };

  return (
    <div
      ref={modalContent}
      className="relative max-h-[800px] w-[480px] rounded-[5px] bg-white p-6"
    >
      <h2 className="text-lg font-bold text-black">Add New Board</h2>
      <p className="mt-3 text-medium-text font-medium text-greyText">
        Board Name
      </p>

      <input
        className="relative z-10 mb-5 mt-2 h-10 w-full rounded border border-slate-300 bg-transparent p-3 text-black placeholder:text-medium-text placeholder:text-placeholder"
        placeholder={"e.g Web Design"}
        onChange={(e) => {
          setTaskTitle(e.target.value);
          isFieldEmpty(e, errorMessage);
        }}
        id="taskTitle"
      />
      <p
        ref={errorMessage}
        className={`titleError absolute right-10 top-[107px] hidden text-medium-text text-red-500`}
      >
        Can&apos;t be empty
      </p>

      <p className="mt-3 text-medium-text font-medium text-greyText">
        Board Columns
      </p>

      <div
        ref={tasksContainer}
        className="max-h-[220px] overflow-auto"
        id="subtasks"
      >
        {subtasks?.map((subtask, index) => (
          <Subtask
            key={index}
            deleteSubTask={removeSubTask}
            subTaskTitle={subtask}
            placeholder="e.g To Do, In Progress, Done"
          />
        ))}
      </div>

      <CustomButton {...addColumnButtonProps} />
      <CustomButton {...addBoardButtonProps} />
    </div>
  );
}

export default AddNewBoardModal;

//use correct names for functions and variables
