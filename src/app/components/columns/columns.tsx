import { useContext, useState } from "react";
import { ProjectsData } from "../../layout";
import Column from "./column";
import { ColumnType } from "../../types";
import Modal from "../modal";

function Columns() {
  const {
    projects,
    setProjects,
    boardIndex,
    setBoardIndex,
    isModalOpen,
    setIsModalOpen,
  } = useContext(ProjectsData);

  const columns = projects.boards[boardIndex].columns;

  return (
    <div className="ml-4 mt-6 flex h-[100vh] w-[95vw] overflow-auto tablet:h-[calc(100vh-128px)] tablet:w-[calc(100vw-320px)]">
      {columns.map((column: ColumnType, index: number) => {
        return <Column key={column.name} column={column} columnIndex={index} />;
      })}
    </div>
  );
}

export default Columns;
