import { getTaskProgress, type Task } from "./model";
export function TaskProgress({
  task,
  compact = false,
}: {
  task: Task;
  compact?: boolean;
}) {
  const { completed, total } = getTaskProgress(task);
  if (compact) {
    if (!total) return null;
    return (
      <>
        <span className="sr-only">
          {completed} of {total} subtasks
        </span>
        <span
          className={completed === total ? "finished" : "progress"}
          aria-hidden="true"
        >
          {completed === total ? (
            "✓ "
          ) : (
            <span
              className="track"
              style={{ maskSize: `${100 / Math.min(total, 8)}% 100%` }}
            >
              <span style={{ width: `${(100 * completed) / total}%` }} />
            </span>
          )}
          {completed}/{total}
        </span>
      </>
    );
  }
  return (
    <>
      {completed} of {total} subtasks
    </>
  );
}
