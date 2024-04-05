import { useContext } from "react";
import { ProjectsData } from "../layout";

function Sidebar() {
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
      return "bg-blue-100";
    }
    return "";
  };

  const numberOfBoards = projects.boards.length;

  return (
    <div className="hidden h-full w-[300px] border border-[#e5e7eb] bg-white tablet:block">
      <div className="h-[80px] bg-[url('/assets/logo-mobile.svg')] bg-[left_1.5rem_top_1.5rem] bg-no-repeat tablet:border-[#e5e7eb] tablet:bg-[url('/assets/logo-dark.svg')]"></div>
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
  );
}

export default Sidebar;
