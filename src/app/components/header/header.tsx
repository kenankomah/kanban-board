import { useContext, useState } from "react";
import { ProjectsData } from "../../layout";
import Modal from "../modal";

function Header() {
  const [openModal, setOpenModal] = useState(false);
  const { projects, setProjects, boardIndex, sidebarHidden } =
    useContext(ProjectsData);

  const addTask = () => {
    const newTask = {
      title: "New Task",
      description: "",
      status: "Todo",
      subtasks: [],
    };

    const updatedProjects = { ...projects };
    const tasks = updatedProjects.boards[boardIndex].columns[2].tasks;
    tasks.push(newTask);
    setProjects(updatedProjects);

    // setProjects({
    //   ...projects,
    //   boards: projects.boards.map((board: any) => ({
    //     ...board,
    //     columns: board.columns.map((column: any, index: number) => {
    //       if (index !== 0) return column;
    //       return { ...column, tasks: column.tasks.concat(newTask) };
    //     }),
    //   })),
    // });
  };

  const showLogoOnHeader = sidebarHidden ? "tablet:block" : "tablet:hidden";

  return (
    <div className="flex h-[100px] justify-between border border-x-0 border-[#e5e7eb] bg-white">
      <Modal show={openModal} setIsModalOpen={setOpenModal}>
        <div className="relative h-[100px] w-[100px] bg-slate-50 ">
          <button onClick={addTask}>Add Task</button>
        </div>
      </Modal>
      <div className="flex">
        <div
          className={`hidden w-[215px] border-r border-transparent bg-[left_31px_top_35px] bg-no-repeat tablet:block tablet:border-[#e5e7eb] tablet:bg-[url('/assets/logo-dark.svg')] tablet:px-4 ${showLogoOnHeader}`}
        ></div>
        <div className="flex items-center">
          <div className="flex h-[25px] w-[50px] bg-[url('/assets/logo-mobile.svg')] bg-center bg-no-repeat tablet:hidden"></div>
          <h1 className="bold flex items-center px-0 font-bold tablet:px-[30px] tablet:text-[24px]">
            {projects.boards[boardIndex].name}
          </h1>
        </div>
      </div>

      <div className="r-1 fixed right-0 top-[10px] flex items-center justify-self-end p-4">
        <button
          onClick={() => setOpenModal(true)}
          className="mx-3 w-12  rounded-full bg-mainPurple  text-white hover:bg-mainPurpleHover disabled:cursor-not-allowed disabled:opacity-25 mobile:h-8 mobile:w-12 tablet:h-12 tablet:w-[164px]"
        >
          +<span className="hidden tablet:inline-block">Add New Task</span>
        </button>
        <div className="flex cursor-pointer flex-col justify-center px-1 ">
          <div className="my-[0.8px] h-1 w-1 rounded-full bg-[#828fa3]"></div>
          <div className=" my-[0.8px] h-1 w-1 rounded-full bg-[#828fa3]"></div>
          <div className="  my-[0.8px] h-1 w-1 rounded-full bg-[#828fa3]"></div>
        </div>
      </div>
    </div>
  );
}

export default Header;
