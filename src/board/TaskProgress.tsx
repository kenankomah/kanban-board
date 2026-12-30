import { getTaskProgress, type Task } from "./model";
export function TaskProgress({ task }: { task: Task }) {
  const { completed, total } = getTaskProgress(task);
  return (
    <>
      {completed} of {total} subtasks
    </>
  );
}
