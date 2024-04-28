import React, {
  MouseEventHandler,
  MouseEvent,
  useContext,
  useEffect,
  useState,
  useRef,
} from "react";
import { isFieldEmpty } from "./utils";

function Subtask({
  deleteSubTask,
}: {
  deleteSubTask: MouseEventHandler<HTMLDivElement>;
}) {
  const errorMessage = useRef<HTMLParagraphElement>(null);

  return (
    <div
      onClick={deleteSubTask}
      className="relative mt-2 flex items-center justify-between"
    >
      <input
        className={`subtask z-10 mb-0 mt-1 h-10 w-[calc(100%-30px)] border border-slate-300 bg-transparent p-3`}
        placeholder={"e.g Make coffee"}
        onChange={(e) => isFieldEmpty(e, errorMessage)}
      />
      <p
        ref={errorMessage}
        className={`errorMessage absolute right-10 hidden text-red-500`}
      >
        Can&apos;t be empty
      </p>
      <div className="close flex h-10 cursor-pointer items-center justify-center">
        <div className="close h-4 w-4 bg-[url('/assets/icon-cross.svg')] bg-no-repeat"></div>
      </div>
    </div>
  );
}

export default Subtask;
