import React, { useContext, useState } from "react";
import { ProjectsType, TaskType } from "../../types";
import Modal from "../modal";
import TaskDetails from "./taskDetails";
import { completedSubtasks } from "./utils";
import ManageTasks from "../manageTasks/manageTasks";
import DeleteItem from "../deleteItem";
import { ProjectsData } from "@/app/layout";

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

  const randomNum = Math.floor(Math.random() * 10000);
  // console.log("Random Number:", randomNum);

  const {
    projects,
    setProjects,
    boardIndex,
  }: { projects: ProjectsType; setProjects: Function; boardIndex: number } =
    useContext(ProjectsData);

  const deleteTask = () => {
    // setProjects({});
    // setProjects(projects);
    const updatedProjects = { ...projects };
    const targetColumn =
      updatedProjects.boards[boardIndex].columns[columnIndex].tasks;
    // console.log("targetColumn:", targetColumn);
    targetColumn.splice(taskIndex, 1);
    setProjects(updatedProjects);
  };

  const moveTask = (colIndex: number, updatedTaskIndex: number) => {
    const updatedProjects = { ...projects };
    const destinationColumn =
      updatedProjects.boards[boardIndex].columns[colIndex]?.tasks;
    // destinationColumn.push(task);
    destinationColumn?.splice(updatedTaskIndex, 0, task);
    setProjects(updatedProjects);
  };

  const totalSubtasks = task.subtasks.length;

  const handleDragStart = (event: React.DragEvent<HTMLDivElement>) => {
    // console.log("Dragged Task:", task);
    event.dataTransfer.setData("text/plain", JSON.stringify(task));
    event.currentTarget.classList.add("dragging");
  };

  const handleDragEnd = (event: React.DragEvent<HTMLDivElement>) => {
    let updatedTaskIndex;
    const cols = document.querySelector(".swim-lane:has(div.dragging)");
    const swimLanes = document.querySelectorAll(".swim-lane");

    let destinationColIndex;
    swimLanes.forEach((swimLane, i) => {
      if (swimLane.querySelector(".dragging")) {
        destinationColIndex = i;
      }
    });

    cols?.querySelectorAll(".task").forEach((col, i) => {
      if (col.classList.contains("dragging")) {
        updatedTaskIndex = i;
      }
    });
    console.log("Col Index:", destinationColIndex);
    console.log("Updated Task Index:", updatedTaskIndex);

    // console.log("tasktasktask:", task);

    // document.querySelectorAll(".task").forEach((task) => {
    //   task.classList.remove("dragging");
    // });
    event.currentTarget.classList.remove("dragging");

    // moveTask(columnIndex, taskIndex);
    // moveTask(destinationColIndex, updatedTaskIndex);

    // console.log("original col:", columnIndex);
    // console.log("original taskIndex:", taskIndex);
    // console.log("projects:", projects);

    // if (document.querySelector(".blank")) {
    //   // document.removeChild(blankTask);
    //   document.querySelector(".blank").remove();
    // }
  };

  const handleDroppedTask = (updatedTask: TaskType) => {
    // Perform the necessary logic for handling the dropped task
    // For example, you can update the task's columnIndex and taskIndex
    // Update the task's columnIndex and taskIndex
    // const updatedTaskList = [...columnList];
    // updatedTaskList[columnIndex].tasks.splice(taskIndex + 1, 0, updatedTask);
    // setColumnList(updatedTaskList);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    // event.preventDefault();
    // const droppedTask = JSON.parse(event.dataTransfer.getData("text/plain"));
    // // Perform the necessary logic for handling the dropped task
    // // For example, you can update the task's columnIndex and taskIndex
    // const updatedTask = {
    //   ...droppedTask,
    //   columnIndex,
    //   taskIndex: taskIndex + 1,
    // };
    // // console.log("Updated Task:", updatedTask);
    // // Call a function to handle the dropped task
    // handleDroppedTask(updatedTask);
    // console.log("Dropped Task:", droppedTask);
    // console.log("projects:", projects);
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    console.log("Dragged Over");
    const draggedOverTask = event.currentTarget;
    draggedOverTask.classList.add("dragging");
  };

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

      <div
        onClick={() => setOpenModal(true)}
        onDragStart={handleDragStart}
        // onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDrop={handleDrop}
        // onDragExit={() => console.log("Dragged Out")}
        // onDragEnter={() => console.log("Dragged In")}
        // onDragLeave={() => console.log("Dragged Left")}
        // onDragLeaveCapture={() => console.log("Dragged Left Capture")}
        // onDragOverCapture={() => console.log("Dragged Over Capture")}
        // onDragStartCapture={() => console.log("Dragged Start Capture")}
        // onDragEndCapture={() => console.log("Dragged End Capture")}
        // onDragEnterCapture={(e) => {
        //   e.preventDefault();
        //   e.currentTarget.classList.add("dragging");
        // }}
        // onDragLeaveCapture={(e) => {
        //   e.preventDefault();
        //   e.currentTarget.classList.remove("dragging");
        // }}
        draggable
        className="task hover:text-m my-6 cursor-pointer rounded-lg bg-white p-4 font-bold drop-shadow-md transition-all duration-500 ease-in-out last:mb-20 hover:text-mainPurple hover:shadow-lg"
        key={task.title}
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
    </>
  );
}

export default Task;
