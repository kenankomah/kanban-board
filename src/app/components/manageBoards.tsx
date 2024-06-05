import CustomButton from "./customButton";
import { BoardType, ButtonProps } from "../types";
import Column from "./subitem";
import { useContext, useRef, useState } from "react";
import {
  checkIfSubItemsEmpty,
  highlightEmptyField,
  isFieldEmpty,
} from "./utils";
import { ProjectsData } from "../layout";

interface ManageBoardModalProps {
  setIsModalOpen: Function;
  editMode?: boolean;
}

function ManageBoardModal({ setIsModalOpen, editMode }: ManageBoardModalProps) {
  const [boardTitle, setBoardTitle] = useState("");
  const [columns, setColumns] = useState<string[]>([""]);
  const { projects, setProjects, setBoardIndex } = useContext(ProjectsData);
  const columnsListContainer = useRef<HTMLDivElement>(null);
  const modalContent = useRef<HTMLDivElement>(null);
  const errorMessage = useRef<HTMLParagraphElement>(null);

  //consider moving functions and variables to a separate file

  function getColumns() {
    const columnsList = Array.from(
      modalContent.current?.querySelectorAll(":not(.hidden) > .column") || [],
    );

    return columnsList.map((column) => {
      return (column as HTMLInputElement).value;
    });
  }

  const addBoard = () => {
    const isTitleEmpty = boardTitle === "";
    const content = modalContent.current;

    const createColumnsData = () => {
      return getColumns().map((column) => {
        return { name: column, tasks: [] };
      });
    };

    if (!isTitleEmpty && !checkIfSubItemsEmpty(modalContent)) {
      const newBoard: BoardType = {
        name: boardTitle,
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
          ?.querySelector("#boardTitle + .titleError")
          ?.classList.remove("hidden");

        content?.querySelector("#boardTitle")?.classList.add("!border-red-500");
        content
          ?.querySelector("#boardTitle")
          ?.classList.add("focus:outline-red-500");
      }

      if (checkIfSubItemsEmpty(modalContent)) {
        highlightEmptyField(modalContent);
      }
    }
  };

  const addColumn = () => {
    const content = modalContent.current;

    highlightEmptyField(columnsListContainer);
    if (!checkIfSubItemsEmpty(modalContent)) {
      setColumns([...columns, ""]);
      content
        ?.querySelector("#boardTitle")
        ?.classList.remove("!border-red-500");
    }
  };

  const manageBoardButtonProps: ButtonProps = {
    onClick: addBoard,
    label: editMode ? "Save Changes" : "Add New Board",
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

  const removeColumn = (e: React.MouseEvent<HTMLDivElement>) => {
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
          setBoardTitle(e.target.value);
          isFieldEmpty(e, errorMessage);
        }}
        id="boardTitle"
      />
      <p
        ref={errorMessage}
        className={`titleError absolute right-10 top-[103px] hidden text-medium-text text-red-500`}
      >
        Can&apos;t be empty
      </p>

      <p className="mt-3 text-medium-text font-medium text-greyText">
        Board Columns
      </p>

      <div
        ref={columnsListContainer}
        className="max-h-[220px] overflow-auto"
        id="columns"
      >
        {columns?.map((column, index) => (
          <Column
            key={index}
            deleteSubItem={removeColumn}
            subItemTitle={column}
            placeholder="e.g To Do, In Progress, Done"
          />
        ))}
      </div>

      <CustomButton {...addColumnButtonProps} />
      <CustomButton {...manageBoardButtonProps} />
    </div>
  );
}

export default ManageBoardModal;
