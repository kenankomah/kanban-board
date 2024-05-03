import React, { useContext } from "react";
import BoardIcon from "./boardIcon";
import { ProjectsData } from "../../layout";

function BoardList() {
  const { projects, setProjects, boardIndex, setBoardIndex } =
    useContext(ProjectsData);

  // const selectBoard = (index: number) => {
  //   setBoardIndex(index);
  // };

  const addBoard = () => {
    const newBoard = {
      name: "New Board",
      columns: [],
    };

    setProjects({
      ...projects,
      boards: projects.boards.concat(newBoard),
    });
  };

  const selectedBoardStyling = (index: number) => {
    if (index === boardIndex) {
      return "bg-mainPurple rounded-r-full text-white hover:text-white hover:!bg-mainPurple selected-board";
    }
    return "";
  };

  return (
    <div className="">
      <ul className="h-[680px] overflow-auto">
        {projects.boards.map((project: any, index: number) => (
          <li
            onClick={() => {
              // selectBoard(index);
              setBoardIndex(index);
            }}
            key={project.name + index}
            className={`group cursor-pointer ${selectedBoardStyling(index)} hover:bg-lightBlue flex h-12 w-[275px] items-center px-7 hover:rounded-r-full hover:text-mainPurple`}
          >
            <BoardIcon />
            <p className="px-3">{project.name}</p>
          </li>
        ))}
        <li
          onClick={addBoard}
          className="create-board hover:bg-lightBlue flex h-12 w-[275px] cursor-pointer items-center px-7 hover:rounded-r-full"
        >
          <BoardIcon />
          <p className="px-3 text-mainPurple">+ Create New Board</p>
        </li>
      </ul>
    </div>
  );
}

export default BoardList;
