import React, { useState, useRef } from "react";
import { checkIfSubtasksEmpty, highlightEmptyField } from "./utils";
import Subtask from "./subtask";
import { ButtonProps, SubtaskType } from "../../types";
import CustomButton from "../customButton";

interface SubtasksProps {
  subtasksList: SubtaskType[] | undefined;
}
function Subtasks({ subtasksList }: SubtasksProps) {
  const [subtasks, setSubtasks] = useState<SubtaskType[]>(subtasksList || []);
  const tasksContainer = useRef<HTMLDivElement>(null);

  const addSubTask = () => {
    const numberOfSubtasks = document.querySelectorAll(".subtask").length;
    setTimeout(() => {
      if (numberOfSubtasks) {
        document
          .querySelectorAll(".subtask")
          [numberOfSubtasks - 1].scrollIntoView();
      }
    }, 0);

    highlightEmptyField(tasksContainer);
    if (!checkIfSubtasksEmpty(tasksContainer)) {
      setSubtasks([...subtasks, { title: "", isCompleted: false }]);
      return;
    }
  };

  const removeSubTask = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLDivElement;

    if (target.classList.contains("close")) {
      const currentTarget = e.currentTarget as HTMLDivElement;
      currentTarget.classList.add("hidden");
    }
  };

  const buttonProps: ButtonProps = {
    onClick: addSubTask,
    label: "+Add New Subtask",
    bgColor: "bg-modalButton",
    labelColor: "text-mainPurple",
    bgColorHover: "bg-modalButtonHover",
  };

  return (
    <>
      <p className="medium-text mt-4 text-medium-text font-medium text-greyText">
        Subtasks
      </p>
      <div
        ref={tasksContainer}
        className="max-h-[220px] overflow-auto"
        id="subtasks"
      >
        {subtasks?.map((subtask, index) => (
          <Subtask
            key={index}
            deleteSubTask={removeSubTask}
            subTaskTitle={subtask.title}
            complete={subtask.isCompleted}
          />
        ))}
      </div>

      <CustomButton {...buttonProps} />
    </>
  );
}

export default Subtasks;
