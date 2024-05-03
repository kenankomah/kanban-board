import { useContext, useState } from "react";
import { ProjectsData } from "../../layout";
import BoardIcon from "./boardIcon";
import BoardList from "./boardList";
import HideSidebarIcon from "./hideSidebarIcon";

function Sidebar() {
  const { projects, sidebarHidden, setSidebarHidden } =
    useContext(ProjectsData);

  const toggleSidebar = () => {
    setSidebarHidden(!sidebarHidden);
  };

  const numberOfBoards = projects.boards.length;
  const sidebarHiddenStyle = sidebarHidden ? "hidden" : "block";
  const toggleButtonStyle = sidebarHidden ? "block" : "hidden";

  return (
    <>
      {/* {!sidebarHidden ? ( */}
      <div
        className={`hidden h-full w-[300px] min-w-[300px] flex-col justify-between border border-[#e5e7eb] bg-white pb-10 font-medium text-greyText transition duration-500 tablet:${sidebarHiddenStyle}`}
      >
        <div className="bg-white">
          <div className="h-[80px] bg-[url('/assets/logo-mobile.svg')] bg-[left_30px_top_35px] bg-no-repeat tablet:border-[#e5e7eb] tablet:bg-[url('/assets/logo-dark.svg')]"></div>
          <p className="mt-4 flex h-12 w-full items-center px-7">
            ALL BOARDS ({numberOfBoards})
          </p>
          <BoardList />
        </div>
        <div className="h-12 bg-white py-5 pb-10 pr-6 " onClick={toggleSidebar}>
          <div className="hover:bg-lightBlue group fixed  bottom-7 flex h-12 w-[273px] cursor-pointer items-center rounded-r-full bg-no-repeat pl-6 pr-6 hover:text-mainPurple">
            <HideSidebarIcon /> <p className="inline px-3">Hide Sidebar</p>
          </div>
        </div>
      </div>
      {/* ) : ( */}
      <div
        onClick={toggleSidebar}
        className={`fixed bottom-7 z-10 h-12 w-14 cursor-pointer rounded-r-full bg-mainPurple bg-[url('/assets/icon-show-sidebar.svg')] bg-[length:17px_12px] bg-[17px_18px] bg-no-repeat hover:bg-mainPurpleHover ${toggleButtonStyle}`}
      ></div>
      {/* )} */}
    </>
  );
}

export default Sidebar;
