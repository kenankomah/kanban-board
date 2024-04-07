import { useContext, useState } from "react";
import { ProjectsData } from "../../layout";
import BoardIcon from "./boardIcon";

function Sidebar() {
  const {
    projects,
    setProjects,
    boardIndex,
    setBoardIndex,
    sidebarHidden,
    setSidebarHidden,
  } = useContext(ProjectsData);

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

  const toggleSidebar = () => {
    setSidebarHidden(!sidebarHidden);
  };

  const numberOfBoards = projects.boards.length;

  const boardIconColor = (index: number) => {
    if (index === boardIndex) {
      return "#ffffff";
    }
  };

  return (
    <>
      {!sidebarHidden ? (
        <div className="hidden h-full w-[300px] min-w-[300px] flex-col justify-between border border-[#e5e7eb] bg-white font-bold text-[#828fa3] tablet:flex">
          <div className="bg-white">
            <div className="h-[80px] bg-[url('/assets/logo-mobile.svg')] bg-[left_30px_top_27px] bg-no-repeat tablet:border-[#e5e7eb] tablet:bg-[url('/assets/logo-dark.svg')]"></div>
            <p className="mt-4 flex h-12 w-full items-center px-7">
              ALL BOARDS ({numberOfBoards})
            </p>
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
          </div>
          <div className="bg-white px-5 py-5 pb-10" onClick={toggleSidebar}>
            <div className="mx-2 cursor-pointer bg-[url('/assets/icon-hide-sidebar.svg')] bg-left bg-no-repeat">
              <p className="inline px-8">Hide Sidebar</p>
            </div>
          </div>
        </div>
      ) : (
        <div
          onClick={toggleSidebar}
          className="fixed bottom-7 h-12 w-14 cursor-pointer rounded-r-full bg-mainPurple bg-[url('/assets/icon-show-sidebar.svg')] bg-[length:17px_12px] bg-[17px_18px] bg-no-repeat"
        ></div>
      )}
    </>
  );
}

export default Sidebar;
