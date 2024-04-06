import { useContext, useState } from "react";
import Image from "next/image";
import { ProjectsData } from "../layout";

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
      return "bg-blue-100";
    }
    return "";
  };

  const toggleSidebar = () => {
    setSidebarHidden(!sidebarHidden);
  };

  const numberOfBoards = projects.boards.length;

  return (
    <>
      {!sidebarHidden ? (
        <div className="hidden h-full w-[300px] flex-col justify-between border border-[#e5e7eb] bg-white tablet:flex">
          <div>
            <div className="h-[80px] bg-[url('/assets/logo-mobile.svg')] bg-[left_22px_top_27px] bg-no-repeat tablet:border-[#e5e7eb] tablet:bg-[url('/assets/logo-dark.svg')]"></div>
            <p>ALL BOARDS ({numberOfBoards})</p>
            <nav>
              <ul>
                {projects.boards.map((project: any, index: number) => (
                  <li
                    onClick={() => {
                      selectBoard(index);
                    }}
                    key={project.name + index}
                    className={`cursor-pointer ${selectedBoardStyling(index)}`}
                  >
                    {project.name}
                  </li>
                ))}
                <li onClick={addBoard} className="cursor-pointer">
                  + Create New Board
                </li>
              </ul>
            </nav>
          </div>
          <div className="my-5 mb-10 px-5" onClick={toggleSidebar}>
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
