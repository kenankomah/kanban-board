import { useContext } from "react";
import { ProjectsData } from "../../layout";
import Column from "./column";
import { ColumnType } from "../../types";

function Columns() {
  const { projects, boardIndex, sidebarHidden } = useContext(ProjectsData);

  const columns = projects.boards[boardIndex].columns;

  const hiddenSidebarStyles = sidebarHidden
    ? "tablet:w-[calc(100vw-20px)]"
    : "tablet:w-[calc(100vw-320px)]";

  return (
    <div
      id="columns-container"
      className={` ml-4 mt-6 flex h-[100vh] w-[95vw] overflow-auto tablet:h-[calc(100vh-128px)] ${hiddenSidebarStyles}`}
    >
      {columns.map((column: ColumnType, index: number) => {
        return (
          <Column
            key={`${column.name}${index}`}
            column={column}
            columnIndex={index}
          />
        );
      })}
    </div>
  );
}

export default Columns;
