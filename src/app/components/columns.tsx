import { useContext } from "react";
import { ProjectsData } from "../layout";

function Columns() {
  const { projects, setProjects, boardIndex, setBoardIndex } =
    useContext(ProjectsData);

  const columns = projects.boards[boardIndex].columns;

  return (
    <div>
      <h1>
        {columns.map((column) => {
          return <p key={column.name}>{column.name}</p>;
        })}
      </h1>
    </div>
  );
}

export default Columns;
