import React, { useContext, useEffect, useState } from "react";
import { ProjectsData } from "../../layout";
import { ProjectsType } from "../../types";

function AddTasks() {
  const {
    projects,
    setProjects,
    boardIndex,
  }: { projects: ProjectsType; setProjects: Function; boardIndex: number } =
    useContext(ProjectsData);

  const [isColumnMenuOpen, setIsColumnMenuOpen] = useState(false);

  useEffect(() => {
    document.querySelector("html")?.addEventListener("click", (e) => {
      const target = e.target as HTMLElement;
      if (
        target?.classList.contains("dropdown-content") ||
        target?.classList.contains("dropdown-button") ||
        target?.classList.contains("chevron_container")
      )
        return;
      setIsColumnMenuOpen(false);
    });
  }, []);

  const columns = projects.boards[boardIndex].columns;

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
  return (
    <div className="relative h-[300px] w-[300px] bg-slate-50">
      <div className="relative inline-block w-48 text-sm">
        <button className="dropdown-button hover:bg-lightGray md:h-14 relative flex h-12 w-full cursor-pointer items-center justify-between rounded border-0 bg-white px-5 py-3 text-left text-black drop-shadow-md dark:text-white">
          <div></div>
        </button>

        {columns.map((column) => (
          <div key={column.name}>
            <p>{column.name}</p>
          </div>
        ))}
        {/* <div>
          <p>All Regions</p>
          <p>Africa</p>
          <p>Americas</p>
          <p>Asia</p>
          <p>Europe</p>
          <p>Oceania</p>
        </div> */}
      </div>
      <button onClick={addTask}>Add Taskdfd</button>
    </div>
  );
}

export default AddTasks;
