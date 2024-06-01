import React, { useContext, useState } from "react";
import BoardIcon from "./boardIcon";
import { ProjectsData } from "../../layout";
import Modal from "../modal";
import AddNewBoardModal from "./addNewBoard";

function BoardList() {
  const [openAddBoardModal, setOpenAddBoardModal] = useState(false);
  const { projects, setProjects, boardIndex, setBoardIndex } =
    useContext(ProjectsData);

  // const selectBoard = (index: number) => {
  //   setBoardIndex(index);
  // };

  const addBoard = () => {
    setOpenAddBoardModal(true);
    // const newBoard = {
    //   name: "New Board",
    //   columns: [],
    // };

    // setProjects({
    //   ...projects,
    //   boards: projects.boards.concat(newBoard),
    // });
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
        {/** Add empty children prop */}
        <AddNewBoardModal />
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
