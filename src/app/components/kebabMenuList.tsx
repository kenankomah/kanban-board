import React, { FC, useState } from "react";
import Modal from "./modal";

export default function KebabMenuList({
  edit,
  remove,
  setIsModalOpen,
  setOpenEditModal,
  setOpenDeleteModal,
  setShowKebabMenu,
}: {
  edit: string;
  remove: string;
  setIsModalOpen?: Function;
  setOpenEditModal: Function;
  setOpenDeleteModal: Function;
  setShowKebabMenu?: Function;
}) {
  function editTask() {
    if (setIsModalOpen) setIsModalOpen(false);
    if (setShowKebabMenu) setShowKebabMenu(false);

    setOpenEditModal(true);
  }

  function deleteTask() {
    if (setIsModalOpen) setIsModalOpen(false);
    if (setShowKebabMenu) setShowKebabMenu(false);

    setOpenDeleteModal(true);
  }

  return (
    <div className="w-[190px] rounded-[5px] bg-menuBackground text-greyText">
      <p
        onClick={editTask}
        className="cursor-pointer rounded-t-[5px] p-2 pl-3 hover:bg-[#e0e0f3] hover:text-black"
      >
        {edit}
      </p>
      <p
        onClick={deleteTask}
        className="cursor-pointer rounded-b-[5px] p-2 pl-3 text-delete hover:bg-[#e0e0f3] hover:text-[#ff0000]"
      >
        {remove}
      </p>
    </div>
  );
}
