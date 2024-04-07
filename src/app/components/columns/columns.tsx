import { useContext } from "react";
import { ProjectsData } from "../../layout";
import Column from "./column";

function Columns() {
  const { projects, setProjects, boardIndex, setBoardIndex } =
    useContext(ProjectsData);

  const columns = projects.boards[boardIndex].columns;

  return (
    <div className="ml-4 mt-6 flex">
      {columns.map((column, index: number) => {
        return <Column key={column.name} column={column} index={index} />;
      })}
    </div>
  );
}

export default Columns;
