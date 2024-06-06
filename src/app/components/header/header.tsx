import { useContext, useState } from "react";
import { ProjectsData } from "../../layout";
import Modal from "../modal";
import ManageTasks from "../manageTasks/manageTasks";
import KebabMenuList from "../kebabMenuList";
import ManageBoardModal from "../manageBoards";
import DeleteItem from "../deleteItem";

function Header() {
  const [openModal, setOpenModal] = useState(false);
  const [showKebabMenu, setShowKebabMenu] = useState(false);
  const [openEditModal, setOpenEditModal] = useState(false);
  const [openDeleteModal, setOpenDeleteModal] = useState(false);

  const { projects, boardIndex, sidebarHidden } = useContext(ProjectsData);
  const showLogoOnHeader = sidebarHidden ? "tablet:block" : "tablet:hidden";
  const numberOfColumns = projects.boards[boardIndex]?.columns.length;
  const hasBoard = projects.boards.length;
  const disableButton = !hasBoard || !numberOfColumns;

  return (
    <div className="flex h-[100px] justify-between border border-x-0 border-[#e5e7eb] bg-white">
      <Modal show={openModal} setIsModalOpen={setOpenModal}>
        <ManageTasks show={setOpenModal} />
      </Modal>
      <Modal show={openEditModal} setIsModalOpen={setOpenEditModal}>
        <ManageBoardModal setIsModalOpen={setOpenEditModal} editMode={true} />
      </Modal>
      <Modal show={openDeleteModal} setIsModalOpen={setOpenDeleteModal}>
        <DeleteItem show={setOpenDeleteModal} />
      </Modal>
      <div className="flex">
        <div
          className={`hidden w-[215px] border-r border-transparent bg-[left_31px_top_35px] bg-no-repeat tablet:block tablet:border-[#e5e7eb] tablet:bg-[url('/assets/logo-dark.svg')] tablet:px-4 ${showLogoOnHeader}`}
        ></div>
        <div className="flex items-center">
          <div className="flex h-[25px] w-[50px] bg-[url('/assets/logo-mobile.svg')] bg-center bg-no-repeat tablet:hidden"></div>
          <h1 className="bold flex items-center px-0 font-bold tablet:px-[30px] tablet:text-[24px]">
            {projects.boards[boardIndex]?.name}
          </h1>
        </div>
      </div>

      <div className="r-1 fixed right-0 top-[10px] flex items-center justify-self-end p-4 px-6">
        <button
          onClick={() => setOpenModal(true)}
          className="mx-3 w-12  rounded-full bg-mainPurple text-white hover:bg-mainPurpleHover disabled:cursor-not-allowed disabled:opacity-25 mobile:h-8 mobile:w-12 tablet:h-12 tablet:w-[164px]"
          disabled={disableButton}
        >
          <span className="hidden tablet:inline-block">+Add New Task</span>
        </button>
        <div
          onClick={() => setShowKebabMenu(!showKebabMenu)}
          className="h-5 w-3 cursor-pointer bg-ellipsis bg-center bg-no-repeat"
        ></div>
        {showKebabMenu && (
          <div className="absolute right-[20px] top-20">
            <KebabMenuList
              edit={"Edit Board"}
              remove={"Delete Board"}
              setOpenEditModal={setOpenEditModal}
              setOpenDeleteModal={setOpenDeleteModal}
              setShowKebabMenu={setShowKebabMenu}
            />
          </div>
        )}
      </div>
    </div>
  );
}

export default Header;
