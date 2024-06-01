import React, { MouseEventHandler, useState, useRef } from "react";
import { isFieldEmpty } from "./utils";

function Subtask({
  deleteSubTask,
  subTaskTitle,
  complete,
  placeholder,
}: {
  deleteSubTask: MouseEventHandler<HTMLDivElement>;
  subTaskTitle: string;
  complete?: boolean;
  placeholder?: string;
}) {
  const [title, setTitle] = useState(subTaskTitle);
  const errorMessage = useRef<HTMLParagraphElement>(null);

  return (
    <div
      onClick={deleteSubTask}
      className="relative mt-2 flex items-center justify-between"
    >
      <input
        className="subtask  z-10 mb-0 mt-1 h-10 w-[calc(100%-30px)] rounded border border-slate-300 bg-transparent p-3 text-black placeholder:text-medium-text placeholder:text-placeholder"
        placeholder={placeholder || "e.g Make coffee"}
        onChange={(e) => {
          isFieldEmpty(e, errorMessage);
          setTitle(e.target.value);
        }}
        value={title}
        data-complete={complete}
      />
      <p
        ref={errorMessage}
        className="errorMessage absolute right-10 top-[14px] hidden text-medium-text text-red-500"
      >
        Can&apos;t be empty
      </p>
      <div className="close relative right-[5px] flex h-10 cursor-pointer items-center justify-center">
        <div className="close h-4 w-4 bg-[url('/assets/icon-cross.svg')] bg-no-repeat"></div>
      </div>
    </div>
  );
}

export default Subtask;
