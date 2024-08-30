import React, { useState } from "react";
import { TaskType } from "../../types";
import Modal from "../modal";
import TaskDetails from "./taskDetails";
import { completedSubtasks } from "./utils";
import ManageTasks from "../manageTasks/manageTasks";
import DeleteItem from "../deleteItem";
import { Draggable } from "react-beautiful-dnd";

function Task({
  task,
  taskIndex,
  columnIndex,
}: {
  task: TaskType;
  taskIndex: number;
  columnIndex: number;
}) {
  const [openModal, setOpenModal] = useState(false);
  const [openEditModal, setOpenEditModal] = useState(false);
  const [openDeleteModal, setOpenDeleteModal] = useState(false);

  const totalSubtasks = task.subtasks.length;

  const taskId = taskIndex.toString();

  return (
    <>
      <Modal show={openModal} setIsModalOpen={setOpenModal}>
        <TaskDetails
          task={task}
          taskIndex={taskIndex}
          columnIndex={columnIndex}
          setIsModalOpen={setOpenModal}
          setOpenEditModal={setOpenEditModal}
          setOpenDeleteModal={setOpenDeleteModal}
        />
      </Modal>

      <Modal show={openEditModal} setIsModalOpen={setOpenEditModal}>
        <ManageTasks
          show={setOpenEditModal}
          editMode={true}
          taskIndex={taskIndex}
          columnIndex={columnIndex}
          task={task}
        />
      </Modal>

      <Modal show={openDeleteModal} setIsModalOpen={setOpenDeleteModal}>
        <DeleteItem
          show={setOpenDeleteModal}
          taskIndex={taskIndex}
          columnIndex={columnIndex}
          title={task.title}
          taskMode={true}
        />
      </Modal>
      <Draggable
        draggableId={taskId + columnIndex}
        index={taskIndex}
        key={taskId}
      >
        {(provided, snapshot) => (
          console.log("provided", provided),
          console.log("snapshot", snapshot),
          (
            <div
              onClick={() => setOpenModal(true)}
              className="task hover:text-m my-6 cursor-pointer rounded-lg bg-white p-4 font-bold drop-shadow-md transition-all duration-500 ease-in-out last:mb-20 hover:text-mainPurple hover:shadow-lg"
              key={task.title + taskIndex}
              ref={provided.innerRef}
              {...provided.draggableProps}
              {...provided.dragHandleProps}

              // isDragging={snapshot.isDragging}
              // draggable={true}
            >
              <p className="max-h-40 w-[calc(100%-15px)] overflow-auto text-[15px]">
                {task.title}
              </p>
              <div className="flex items-center justify-between">
                <p className="mt-1 text-xs text-greyText">{`${completedSubtasks(
                  task,
                )} of ${totalSubtasks} subtasks`}</p>
              </div>
            </div>
          )
        )}
      </Draggable>
    </>
  );
}

export default Task;
