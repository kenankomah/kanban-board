import React, { useContext, useState } from "react";
import { TaskType } from "../../types";
import { SubtaskType } from "../../types";
import { ProjectsData } from "../../layout";
import Modal from "../modal";

function Task({ task, id }: { task: TaskType; id: string }) {
  const [openModal, setOpenModal] = useState(false);
  const { projects, boardIndex } = useContext(ProjectsData);

  const [selectedTask, setSelectedTask] = useState<TaskType | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string>("");

  const completedSubtasks = task.subtasks.reduce(
    (acc: number, subtask: SubtaskType) => {
      return acc + (subtask.isCompleted ? 1 : 0);
    },
    0,
  );

  function showModal(event: React.MouseEvent<HTMLDivElement>) {
    const taskId = (event.target as HTMLDivElement).id;
    setSelectedTaskId(taskId);
    const columnsId = Number(taskId[0]);
    const tasksId = Number(taskId[1]);

    setSelectedTask(
      projects.boards[boardIndex].columns[columnsId].tasks[tasksId],
    );

    setOpenModal(true);
  }

  const totalSubtasks = task.subtasks.length;

  return (
    <>
      {selectedTaskId === id && openModal && (
        <Modal show={openModal} setIsModalOpen={setOpenModal}>
          <div className="relative h-[100px] w-[100px] bg-slate-50 ">
            <p className=""> {selectedTask?.title}</p>
          </div>
        </Modal>
      )}
      <div
        onClick={showModal}
        className="hover:text-m my-6 cursor-pointer rounded-lg bg-white p-4 font-bold drop-shadow-md  transition-all duration-500 ease-in-out last:mb-20 hover:text-mainPurple hover:shadow-lg"
        key={task.title}
        id={id}
      >
        <p id={id} className="text-[15px]">
          {task.title}
        </p>
        <div className="flex items-center justify-between" id={id}>
          <p
            className="mt-1 text-xs text-greyText"
            id={id}
          >{`${completedSubtasks} of ${totalSubtasks} subtasks`}</p>
        </div>
      </div>
    </>
  );
}

export default Task;
