import { useContext } from "react";
import { ProjectsData } from "../../layout";

function Header() {
  const { projects, setProjects, boardIndex, sidebarHidden } =
    useContext(ProjectsData);

  const handleAddTask = () => {
    const newTask = {
      title: "New Task",
      description: "",
      status: "Todo",
      subtasks: [],
    };

    // setProjects({
    //   ...projects,
    //   boards: projects.boards.map((board: any) => ({
    //     ...board,
    //     columns: board.columns.map((column: any) => ({
    //       ...column,
    //       tasks: column.tasks.concat(newTask),
    //     })),
    //   })),
    // });

    // const updatedProjects = {
    //   ...projects,
    //   boards: projects.boards.map((board: any) => ({
    //     ...board,
    //     columns: board.columns.map((column: any) => ({
    //       ...column,
    //       tasks: column.tasks.concat(newTask),
    //     })),
    //   })),
    // };
    // setProjects

    const updatedProjects = projects;
    updatedProjects.boards[0].name = "Platform creation";

    // setProjects((old: any) => ({ ...old, ...updatedProjects }));
    // setProjects({ ...projects, ...updatedProjects });

    // console.log("updated projects", updatedProjects === projects);

    // console.log("project name", projects.boards[0].name);

    // setProjects({
    //   ...projects,
    //   boards: projects.boards.map((board: any, i: number) => ({
    //     ...board,
    //     name: "Platform creation",
    //   })),
    // });
  };

  const showLogoOnHeader = sidebarHidden ? "tablet:block" : "tablet:hidden";

  return (
    <div className="flex justify-between border border-x-0 border-[#e5e7eb] bg-white tablet:grid-cols-[190px_1fr]">
      <div className="flex">
        <div
          className={`hidden w-[215px] border-r border-transparent bg-[left_31px_top_27px] bg-no-repeat tablet:block tablet:border-[#e5e7eb] tablet:bg-[url('/assets/logo-dark.svg')] tablet:px-4 ${showLogoOnHeader}`}
        ></div>
        <div className="flex items-center">
          <div className="flex h-[25px] w-[50px] bg-[url('/assets/logo-mobile.svg')] bg-center bg-no-repeat tablet:hidden"></div>
          <h1 className="bold flex items-center px-0 font-bold tablet:px-[30px] tablet:text-[24px]">
            {projects.boards[boardIndex].name}
          </h1>
        </div>
      </div>

      <div className="flex justify-self-end p-4">
        <button
          onClick={handleAddTask}
          className="hover:bg-mainPurpleHover mx-3 w-12 rounded-full bg-mainPurple  text-white disabled:cursor-not-allowed disabled:opacity-25 mobile:h-8 mobile:w-12 tablet:h-12 tablet:w-[164px]"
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
