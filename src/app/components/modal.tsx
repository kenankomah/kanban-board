import React, { use, useEffect, useState } from "react";

export default function Modal({
  children,
  isModalOpen,
}: {
  children: React.ReactNode;
  isModalOpen: boolean;
}) {
  console.log("isModalOpen modal comp", isModalOpen);
  const [showModal, setShowModal] = useState(isModalOpen);

  useEffect(() => {
    setShowModal(isModalOpen);
  }, [isModalOpen]);

  const closeModal = () => {
    console.log("close modal clicked");
    setShowModal(false);
  };

  console.log("showModal", showModal);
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
