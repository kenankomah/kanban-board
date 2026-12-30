import { useLayoutEffect, useRef, type ReactNode } from "react";
export function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current!;
    const opener = document.activeElement;
    element.showModal();
    return () => {
      element.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="dialog-title"
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section className="panel">
        <div className="row">
          <h2 id="dialog-title">{title}</h2>
          <button className="icon" aria-label="Close dialog" onClick={close}>
            ×
          </button>
        </div>
        {children}
      </section>
    </dialog>
  );
}
