import { SubtaskType, TaskType } from "../../types";

export const completedSubtasks = (task: TaskType) => {
  return task.subtasks.reduce((acc: number, subtask: SubtaskType) => {
    return acc + (subtask.isCompleted ? 1 : 0);
  }, 0);
};
