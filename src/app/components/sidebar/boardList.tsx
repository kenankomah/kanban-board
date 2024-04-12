import React, { useContext } from "react";
import BoardIcon from "./boardIcon";
import { ProjectsData } from "../../layout";

function BoardList() {
  const { projects, setProjects, boardIndex, setBoardIndex } =
    useContext(ProjectsData);

  const selectBoard = (index: number) => {
    setBoardIndex(index);
  };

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
      return "bg-mainPurple rounded-r-full text-white";
    }
    return "";
  };

  const boardIconColor = (index: number) => {
    if (index === boardIndex) {
      return "#ffffff";
    }
  };
  return (
    <nav className="pr-6">
      <ul>
        {projects.boards.map((project: any, index: number) => (
          <li
            onClick={() => {
              selectBoard(index);
            }}
            key={project.name + index}
            className={`cursor-pointer ${selectedBoardStyling(index)} flex h-12 w-full items-center px-7`}
          >
            <BoardIcon color={boardIconColor(index)} />
            <p className="px-3">{project.name}</p>
          </li>
        ))}
        <li
          onClick={addBoard}
          className="flex h-12 w-full cursor-pointer items-center px-7"
        >
          <BoardIcon color="#635fc7" />
          <p className="px-3 text-mainPurple">+ Create New Board</p>
        </li>
      </ul>
    </nav>
  );
}

export default BoardList;
