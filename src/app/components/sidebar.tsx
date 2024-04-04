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
    <div className=" w-[300px]">
      <p>ALL BOARDS ({numberOfBoards})</p>
      <nav>
        <ul>
          {projects.boards.map((project: any, index: number) => (
            <li
              onClick={() => {
                selectBoard(index);
              }}
              key={project.name}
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
