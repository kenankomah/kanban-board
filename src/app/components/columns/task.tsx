import React, { useState } from "react";
import { TaskType } from "../../types";
import { SubtaskType } from "../../types";
import Modal from "../modal";
import TaskDetails from "./taskDetails";

function Task({ task }: { task: TaskType }) {
  const [openModal, setOpenModal] = useState(false);

  const completedSubtasks = task.subtasks.reduce(
    (acc: number, subtask: SubtaskType) => {
      return acc + (subtask.isCompleted ? 1 : 0);
    },
    0,
  );

  const totalSubtasks = task.subtasks.length;

  return (
    <>
      <Modal show={openModal} setIsModalOpen={setOpenModal}>
        <TaskDetails task={task} />
      </Modal>

      <div
        onClick={() => setOpenModal(true)}
        className="hover:text-m my-6 cursor-pointer rounded-lg bg-white p-4 font-bold drop-shadow-md  transition-all duration-500 ease-in-out last:mb-20 hover:text-mainPurple hover:shadow-lg"
        key={task.title}
      >
        <p className="text-[15px]">{task.title}</p>
        <div className="flex items-center justify-between">
          <p className="mt-1 text-xs text-greyText">{`${completedSubtasks} of ${totalSubtasks} subtasks`}</p>
        </div>
      </div>
    </>
  );
}

export default Task;
