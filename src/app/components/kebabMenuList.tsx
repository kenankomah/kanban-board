import React, { FC, useState } from "react";
import Modal from "./modal";

export default function KebabMenuList({
  edit,
  remove,
  // EditTask,
  setIsModalOpen,
  setOpenEditModal,
}: {
  edit: string;
  remove: string;
  // EditTask: FC;
  setIsModalOpen: Function;
  setOpenEditModal: Function;
}) {
  function editTask() {
    setIsModalOpen(false);
    setOpenEditModal(true);
  }

  // const [openEditModal, setOpenEditModal] = useState(false);

  return (
    <div className="bg-menuBackground w-[190px] rounded-[5px] text-greyText">
      <p
        onClick={editTask}
        className="cursor-pointer rounded-t-[5px] p-2 pl-3 hover:bg-[#e0e0f3] hover:font-medium"
      >
        {edit}
      </p>
      <p
        onClick={() => setIsModalOpen(false)}
        className="text-delete cursor-pointer rounded-b-[5px] p-2 pl-3 hover:bg-[#e0e0f3] hover:font-medium"
      >
        {remove}
      </p>
    </div>
  );
}
