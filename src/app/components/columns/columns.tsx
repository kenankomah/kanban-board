import { useContext, useState } from "react";
import { DragDropContext, DropResult } from "react-beautiful-dnd";
import { ProjectsData } from "../../layout";
import Column from "./column";
import { ColumnType } from "../../types";
import Modal from "../modal";
import ManageBoardModal from "../manageBoards";

function Columns() {
  const { projects, boardIndex, sidebarHidden, setProjects } =
    useContext(ProjectsData);
  const [openModal, setOpenModal] = useState(false);

  const columns = projects.boards[boardIndex]?.columns;
  const numberOfBoards = projects.boards.length;
  const boardName = projects.boards[boardIndex]?.name;

  const hiddenSidebarStyles = sidebarHidden
    ? "tablet:w-[calc(100vw-20px)]"
    : "tablet:w-[calc(100vw-320px)]";

  const handleDragEnd = ({ source, destination }: DropResult) => {
    const sourceColumnIndex = Number(source.droppableId);
    const sourceTaskIndex = source.index;
    const destinationColumnIndex = Number(destination?.droppableId);
    const destinationTaskIndex = Number(destination?.index);

    // Make sure we have a valid destination
    if (!destination) {
      return;
    }

    // Make sure we're actually moving columns
    if (
      source.droppableId === destination.droppableId &&
      source.index === destination.index
    ) {
      return;
    }

    const task = columns[sourceColumnIndex].tasks[sourceTaskIndex];
    deleteTask(sourceColumnIndex, sourceTaskIndex);
    moveTask(destinationColumnIndex, destinationTaskIndex, task);
  };

  const deleteTask = (sourceColumnIndex: number, sourceTaskIndex: number) => {
    const updatedProjects = { ...projects };
    const targetColumn =
      updatedProjects.boards[boardIndex].columns[sourceColumnIndex].tasks;
    targetColumn.splice(sourceTaskIndex, 1);
    setProjects(updatedProjects);
  };

  const moveTask = (
    destinationColumnIndex: number,
    destinationTaskIndex: number,
    task: any,
  ) => {
    const updatedProjects = { ...projects };
    const destinationColumn =
      updatedProjects.boards[boardIndex].columns[destinationColumnIndex]?.tasks;
    destinationColumn?.splice(destinationTaskIndex, 0, task);
    setProjects(updatedProjects);
  };

  return (
    <DragDropContext onDragEnd={handleDragEnd}>
      <div
        id="columns-container"
        className={`ml-4 mt-6 flex h-[100vh] w-[95vw] overflow-auto tablet:h-[calc(100vh-128px)] ${hiddenSidebarStyles}`}
      >
        <Modal show={openModal} setIsModalOpen={setOpenModal}>
          <ManageBoardModal setIsModalOpen={setOpenModal} editMode={true} />
        </Modal>
        {columns?.map((column: ColumnType, index: number) => {
          return (
            <Column
              key={`${column.name}${index}${boardName}`}
              column={column}
              columnIndex={index}
            />
          );
        })}
        {columns?.length ? (
          <div className="relative top-12 mx-3 flex min-h-[400px] w-[280px] min-w-[280px] items-center justify-center rounded-[5px] bg-gradient-to-b from-[#e4ebfa] to-[#f4f7fd]">
            <p
              onClick={() => setOpenModal(true)}
              className="align-center cursor-pointer text-xl font-bold text-greyText"
            >
              +New Column
            </p>
          </div>
        ) : (
          !!numberOfBoards && (
            <div className="flex h-full w-full items-center justify-center">
              <div className="flex flex-col items-center justify-center">
                <p className="text-center text-greyText">
                  This board is empty. Create a new column to get started
                </p>
                <button
                  onClick={() => setOpenModal(true)}
                  className="mx-3 mt-7 w-12 rounded-full bg-mainPurple text-white hover:bg-mainPurpleHover disabled:cursor-not-allowed disabled:opacity-25 mobile:h-8 mobile:w-12 tablet:h-12 tablet:w-[164px]"
                >
                  <span className="hidden tablet:inline-block">
                    +Add New Column
                  </span>
                </button>
              </div>
            </div>
          )
        )}
      </div>
    </DragDropContext>
  );
}

export default Columns;
