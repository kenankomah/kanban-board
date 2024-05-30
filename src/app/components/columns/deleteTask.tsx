import { useContext } from "react";
import { ProjectsData } from "../../layout";
import { ProjectsType } from "../../types";
function DeleteTask({
  show,
  taskIndex,
  columnIndex,
}: {
  show: Function;
  taskIndex: number;
  columnIndex: number;
}) {
  const {
    projects,
    setProjects,
    boardIndex,
  }: { projects: ProjectsType; setProjects: Function; boardIndex: number } =
    useContext(ProjectsData);

  const deleteTask = () => {
    const updatedProjects = { ...projects };
    const startingColumn =
      updatedProjects.boards[boardIndex].columns[columnIndex].tasks;
    startingColumn.splice(taskIndex, 1);
    setProjects(updatedProjects);
  };

  return (
    <div className="w-[190px] rounded-[5px] bg-menuBackground text-greyText">
      <h2>Delete this board?</h2>
      <button onClick={deleteTask} type="button">
        delete
      </button>
      <button
        onClick={() => {
          show(false);
        }}
        type="button"
      >
        cancel
      </button>
    </div>
  );
}

export default DeleteTask;
