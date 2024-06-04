import React, { useContext, useState } from "react";
import BoardIcon from "./boardIcon";
import { ProjectsData } from "../../layout";
import Modal from "../modal";
import AddNewBoardModal from "../manageBoards";

function BoardList() {
  const [openAddBoardModal, setOpenAddBoardModal] = useState(false);
  const { projects, boardIndex, setBoardIndex } = useContext(ProjectsData);

  const addBoard = () => {
    setOpenAddBoardModal(true);
  };

  const selectedBoardStyling = (index: number) => {
    if (index === boardIndex) {
      return "bg-mainPurple rounded-r-full text-white hover:text-white hover:!bg-mainPurple selected-board";
    }
    return "";
  };

  return (
    <div>
      <Modal show={openAddBoardModal} setIsModalOpen={setOpenAddBoardModal}>
        <AddNewBoardModal setIsModalOpen={setOpenAddBoardModal} />
      </Modal>
      <ul className="h-[680px] overflow-auto">
        {projects.boards.map((project: any, index: number) => (
          <li
            onClick={() => {
              // selectBoard(index);
              setBoardIndex(index);
            }}
            key={project.name + index}
            className={`group cursor-pointer ${selectedBoardStyling(index)} flex h-12 w-[275px] items-center px-7 hover:rounded-r-full hover:bg-lightBlue hover:text-mainPurple`}
          >
            <BoardIcon />
            <p className="px-3">{project.name}</p>
          </li>
        ))}
        <li
          onClick={addBoard}
          className="create-board flex h-12 w-[275px] cursor-pointer items-center px-7 hover:rounded-r-full hover:bg-lightBlue"
        >
          <BoardIcon />
          <p className="px-3 text-mainPurple">+ Create New Board</p>
        </li>
      </ul>
    </div>
  );
}

export default BoardList;
