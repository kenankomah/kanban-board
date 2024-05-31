import { useContext } from "react";
import { ProjectsData } from "../../layout";
import { ProjectsType } from "../../types";
function DeleteTask({
  show,
  taskIndex,
  columnIndex,
  title,
}: {
  show: Function;
  taskIndex: number;
  columnIndex: number;
  title: string;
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
    <div className="flex h-[230px] w-[480px] flex-col justify-between rounded-[5px] bg-menuBackground px-7 py-8 text-greyText">
      <h2 className="text-lg font-bold text-[#ea5555]">Delete this Task?</h2>
      <p className="mt-4 text-[13px]">
        Are you sure you want to delete the
        <span className="font-bold"> {`"${title}"`}</span> task and its
        subtasks? This action cannot be reversed.
      </p>

      <div className="flex justify-between">
        <button
          onClick={deleteTask}
          type="button"
          className="mt-4 h-[40px] w-[200px] rounded-full bg-[#ea5555] px-4 py-2 text-white hover:bg-[#ff9898]"
        >
          Delete
        </button>
        <button
          onClick={() => {
            show(false);
          }}
          type="button"
          className="mt-4 h-[40px] w-[200px] rounded-full bg-modalButton px-4 py-2 text-mainPurple hover:bg-modalButtonHover"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

export default DeleteTask;
