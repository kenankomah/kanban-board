import React, { useState, useRef } from "react";
import { checkIfSubItemsEmpty, highlightEmptyField } from "../utils";
import SubItem from "../subitem";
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
    if (!checkIfSubItemsEmpty(tasksContainer)) {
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
          <SubItem
            key={index}
            deleteSubItem={removeSubTask}
            subItemTitle={subtask.title}
            complete={subtask.isCompleted}
          />
        ))}
      </div>

      <CustomButton {...buttonProps} />
    </>
  );
}

export default Subtasks;
