function hideScroll(show: boolean) {
  if (document.querySelector("#columns-container")) {
    (
      document.querySelector("#columns-container") as HTMLDivElement
    ).style.overflow = show ? "hidden" : "auto";
  }
}

export default function Modal({
  children,
  show,
  setIsModalOpen,
}: {
  children: React.ReactNode;
  show: boolean;
  setIsModalOpen: Function;
}) {
  const closeModal = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) {
      setIsModalOpen(false);
    }
  };

  hideScroll(show);

  if (!show) {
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
