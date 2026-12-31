import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

const DraftContext = createContext<RefObject<boolean> | null>(null);
export function useDraftGuard(changed: boolean) {
  const dirtyRef = useContext(DraftContext);
  useLayoutEffect(() => {
    if (!dirtyRef || !changed) return;
    dirtyRef.current = true;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      dirtyRef.current = false;
      window.removeEventListener("beforeunload", warn);
    };
  }, [dirtyRef, changed]);
}

export function Dialog({
  title,
  close,
  wide = false,
  children,
}: {
  title: string;
  close: () => void;
  wide?: boolean;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const dirtyRef = useRef(false);
  const [confirm, setConfirm] = useState(false);
  const lastFocus = useRef<HTMLElement | null>(null);
  const keep = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current!;
    const opener = document.activeElement;
    element.showModal();
    return () => {
      element.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  useLayoutEffect(() => {
    if (confirm) keep.current?.focus();
    else lastFocus.current?.focus();
  }, [confirm]);
  function dismiss() {
    if (confirm) {
      setConfirm(false);
      return;
    }
    if (!dirtyRef.current) {
      close();
      return;
    }
    if (document.activeElement instanceof HTMLElement)
      lastFocus.current = document.activeElement;
    setConfirm(true);
  }
  return (
    <dialog
      ref={dialog}
      className={
        wide ? "w-[min(680px,94vw)] shadow-dialog" : "w-[min(480px,94vw)]"
      }
      aria-labelledby="dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) dismiss();
      }}
    >
      <section className="panel flex min-w-0 flex-col gap-4.5 p-4.5 wrap-anywhere md:p-6 short:py-3">
        <div
          className={
            wide
              ? "row sticky top-0 z-2 -mx-6 -mt-6 border-0 border-b border-solid border-line bg-surface px-6 pt-4.5 pb-3.5"
              : "row"
          }
        >
          <h2
            id="dialog-title"
            className="font-serif text-[27px] leading-[1.2] font-normal tracking-[-0.7px]"
          >
            {confirm ? "Discard unsaved changes?" : title}
          </h2>
          <button
            className="icon"
            aria-label={confirm ? "Return to draft" : "Close dialog"}
            onClick={dismiss}
          >
            ×
          </button>
        </div>
        {confirm && (
          <>
            <p role="alert">
              Your changes will be lost if you discard this draft.
            </p>
            <div className="row">
              <button className="secondary" ref={keep} onClick={dismiss}>
                Keep editing
              </button>
              <button className="danger" onClick={close}>
                Discard changes
              </button>
            </div>
          </>
        )}
        <div className={confirm ? undefined : "contents"} hidden={confirm}>
          <DraftContext.Provider value={dirtyRef}>
            {children}
          </DraftContext.Provider>
        </div>
      </section>
    </dialog>
  );
}
