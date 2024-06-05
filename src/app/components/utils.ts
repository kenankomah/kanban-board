import { RefObject, ChangeEvent } from "react";

export const subItemsList = (subItemsContainer: RefObject<HTMLDivElement>) => {
  return Array.from(
    subItemsContainer.current?.querySelectorAll(":not(.hidden) > .subtask") ||
      [],
  );
};

export function highlightEmptyField(containerDiv: RefObject<HTMLDivElement>) {
  subItemsList(containerDiv).forEach((subtask, index) => {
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

export function checkIfSubItemsEmpty(
  tasksContainer: RefObject<HTMLDivElement>,
) {
  return subItemsList(tasksContainer).some((subItem) => {
    return (subItem as HTMLInputElement).value === "";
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
