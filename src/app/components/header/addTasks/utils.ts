import { RefObject, ChangeEvent } from "react";

export const subtasksList = (subTasksContainer: RefObject<HTMLDivElement>) => {
  return Array.from(
    subTasksContainer.current?.querySelectorAll(":not(.hidden) > .subtask") ||
      [],
  );
};

export function highlightEmptyField(containerDiv: RefObject<HTMLDivElement>) {
  subtasksList(containerDiv).forEach((subtask, index) => {
    const input = subtask as HTMLInputElement;
    if (input.value === "") {
      input.classList.add("!border-red-500");
      input.classList.add("focus:outline-red-500");
      containerDiv.current
        ?.querySelectorAll(":not(.hidden) > .errorMessage")
        [index]?.classList.remove("hidden");
    } else {
      input.classList.remove("!border-red-500");
      input.classList.remove("focus:outline-red-500");
      containerDiv.current
        ?.querySelectorAll(":not(.hidden) > .errorMessage")
        [index]?.classList.add("hidden");
    }
  });
}

export function checkIfSubtasksEmpty(
  tasksContainer: RefObject<HTMLDivElement>,
) {
  return subtasksList(tasksContainer).some((subtask) => {
    return (subtask as HTMLInputElement).value === "";
  });
}

export const isFieldEmpty = (
  e: ChangeEvent<HTMLInputElement>,
  errorMessage: RefObject<HTMLParagraphElement>,
) => {
  const input = e.currentTarget;
  if (input.value === "") {
    input.classList.add("!border-red-500");
    input.classList.add("focus:outline-red-500");
    errorMessage.current?.classList.remove("hidden");
  } else {
    input.classList.remove("!border-red-500");
    input.classList.remove("focus:outline-red-500");
    errorMessage.current?.classList.add("hidden");
  }
};
