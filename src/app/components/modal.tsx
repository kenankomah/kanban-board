import React, { MouseEventHandler, useEffect, useState } from "react";

export default function Modal({
  children,
  show,
  setIsModalOpen,
}: {
  children: React.ReactNode;
  show: boolean;
  setIsModalOpen: Function;
}) {
  const [showModal, setShowModal] = useState(show);

  useEffect(() => {
    setShowModal(show);
  }, [show]);

  const closeModal = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) {
      return;
    }

    setShowModal(false);
    setIsModalOpen(false);
  };

  if (!showModal) {
    return null;
  }

  return (
    <div
      onClick={closeModal}
      className="absolute left-0 top-0 z-10 flex h-full w-full cursor-pointer items-center justify-center bg-black bg-opacity-50"
    >
      {children}
    </div>
  );
}
