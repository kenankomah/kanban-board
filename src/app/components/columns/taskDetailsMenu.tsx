import React, { useState, MouseEvent, useContext } from "react";
import { ProjectsType, TaskType } from "../../types";
import { ProjectsData } from "../../layout";
import DropdownMenu from "../dropdownMenu";

function Menu({ columnIndex, task }: { columnIndex: number; task: TaskType }) {
  const {
    projects,
    boardIndex,
    setProjects,
  }: { projects: ProjectsType; boardIndex: number; setProjects: Function } =
    useContext(ProjectsData);

  const status = projects.boards[boardIndex].columns[columnIndex].name;
  const [selectedColumnName, setSelectedColumnName] = useState(status);

  function taskMover(e: MouseEvent<HTMLDivElement>) {
    const menuColumnIndex =
      (e.target as HTMLDivElement).dataset.index || columnIndex;
    const updatedProjects = { ...projects };

    const destinationColumn =
      updatedProjects.boards[boardIndex].columns[Number(menuColumnIndex)].tasks;

    const startingColumn =
      updatedProjects.boards[boardIndex].columns[columnIndex].tasks;

    const taskIndex = startingColumn.findIndex((t) => t.title === task.title);

    if (columnIndex !== Number(menuColumnIndex)) {
      destinationColumn.push(task);
      startingColumn.splice(taskIndex, 1);
      setProjects(updatedProjects);
    }
  }

  return (
    <DropdownMenu
      taskMover={taskMover}
      selectedColumnName={selectedColumnName}
      setSelectedColumnName={setSelectedColumnName}
    />
  );
}

export default Menu;
