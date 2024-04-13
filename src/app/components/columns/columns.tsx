import { useContext, useState } from "react";
import { ProjectsData } from "../../layout";
import Column from "./column";
import { ColumnType } from "../../types";
import Modal from "../modal";

function Columns() {
  const { projects, setProjects, boardIndex, setBoardIndex, isModalOpen } =
    useContext(ProjectsData);

  const columns = projects.boards[boardIndex].columns;

  console.log("isModalOpen", isModalOpen);

  return (
    <div className="ml-4 mt-6 flex">
      <Modal isModalOpen={isModalOpen}>
        <div className="relative h-[100px] w-[100px] bg-slate-50 ">
          <p className=""> Hello world!</p>
        </div>
      </Modal>
      {columns.map((column: ColumnType, index: number) => {
        return <Column key={column.name} column={column} index={index} />;
      })}
    </div>
  );
}

export default Columns;
