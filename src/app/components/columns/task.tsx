import React, { useState } from "react";
import { TaskType } from "../../types";
import Modal from "../modal";
import TaskDetails from "./taskDetails";
import { completedSubtasks } from "./utils";

function Task({
  task,
  index,
  columnIndex,
}: {
  task: TaskType;
  index: number;
  columnIndex: number;
}) {
  const [openModal, setOpenModal] = useState(false);
  const totalSubtasks = task.subtasks.length;

  return (
    <>
      <Modal show={openModal} setIsModalOpen={setOpenModal}>
        <TaskDetails task={task} index={index} columnIndex={columnIndex} />
      </Modal>

      <div
        onClick={() => setOpenModal(true)}
        className="hover:text-m my-6 cursor-pointer rounded-lg bg-white p-4 font-bold drop-shadow-md  transition-all duration-500 ease-in-out last:mb-20 hover:text-mainPurple hover:shadow-lg"
        key={task.title}
      >
        <p className="max-h-40 w-[calc(100%-15px)] overflow-auto text-[15px]">
          {task.title}
        </p>
        <div className="flex items-center justify-between">
          <p className="mt-1 text-xs text-greyText">{`${completedSubtasks(task)} of ${totalSubtasks} subtasks`}</p>
        </div>
      </div>
    </>
  );
}

export default Task;
