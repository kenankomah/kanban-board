import { columnKey, type Board, type Column, type Task } from "./model";

export type TaskPriorityFilter = "" | "low" | "medium" | "high" | "urgent";

export type BoardFilter = {
  query: string;
  columnId: string;
  priority: TaskPriorityFilter;
  assignee: string;
  onlyBlocked: boolean;
  onlyIncomplete: boolean;
};

export const EMPTY_BOARD_FILTER: BoardFilter = {
  query: "",
  columnId: "",
  priority: "",
  assignee: "",
  onlyBlocked: false,
  onlyIncomplete: false,
};

const VALID_PRIORITIES = new Set<TaskPriorityFilter>([
  "",
  "low",
  "medium",
  "high",
  "urgent",
]);

export function hasActiveFilter(filter: BoardFilter): boolean {
  return Boolean(
    filter.query.trim() ||
      filter.columnId ||
      filter.priority ||
      filter.assignee.trim() ||
      filter.onlyBlocked ||
      filter.onlyIncomplete,
  );
}

export function isDoneColumn(column: Column): boolean {
  return column.category === "done" || columnKey(column.name) === "done";
}

export function isTaskBlocked(task: Task, board: Board): boolean {
  const deps = task.dependsOnTaskIds ?? [];
  if (deps.length === 0) return false;
  const doneTaskIds = new Set<string>();
  for (const col of board.columns) {
    if (isDoneColumn(col)) {
      for (const t of col.tasks) doneTaskIds.add(t.id);
    }
  }
  return deps.some((depId) => !doneTaskIds.has(depId));
}

export function resolveColumnId(
  board: Board,
  columnRef: string | undefined,
): string {
  const raw = columnRef?.trim() ?? "";
  if (!raw) return "";
  const exactId = board.columns.find((c) => c.id === raw);
  if (exactId) return exactId.id;
  const targetKey = columnKey(raw);
  const byName = board.columns.find((c) => columnKey(c.name) === targetKey);
  if (byName) return byName.id;
  const byCategory = board.columns.find(
    (c) => c.category && c.category.toLowerCase() === raw.toLowerCase(),
  );
  return byCategory?.id ?? "";
}

export function normalizeBoardFilter(
  input: Partial<BoardFilter> & { column?: string },
  board: Board,
): BoardFilter {
  const rawPriority = (input.priority ?? "").trim().toLowerCase() as TaskPriorityFilter;
  const priority: TaskPriorityFilter = VALID_PRIORITIES.has(rawPriority)
    ? rawPriority
    : "";
  const columnId = resolveColumnId(board, input.columnId ?? input.column);
  return {
    query: typeof input.query === "string" ? input.query.trim() : "",
    columnId,
    priority,
    assignee: typeof input.assignee === "string" ? input.assignee.trim() : "",
    onlyBlocked: Boolean(input.onlyBlocked),
    onlyIncomplete: Boolean(input.onlyIncomplete),
  };
}

export function matchesBoardFilter(
  task: Task,
  column: Column,
  board: Board,
  filter: BoardFilter,
): boolean {
  if (filter.columnId && column.id !== filter.columnId) {
    return false;
  }

  if (filter.priority) {
    const taskPriority = (task.priority ?? "medium").toLowerCase();
    if (taskPriority !== filter.priority) return false;
  }

  if (filter.assignee.trim()) {
    const wanted = filter.assignee.trim().toLowerCase();
    if (wanted === "unassigned" || wanted === "none") {
      if (task.assigneeLabel?.trim() || task.assigneeType) return false;
    } else if (wanted === "agent") {
      if (task.assigneeType !== "agent") return false;
    } else if (wanted === "human" || wanted === "user") {
      if (task.assigneeType !== "user") return false;
    } else {
      const name = (task.assigneeLabel ?? "").toLowerCase();
      if (!name.includes(wanted)) return false;
    }
  }

  if (filter.onlyBlocked && !isTaskBlocked(task, board)) {
    return false;
  }

  if (filter.onlyIncomplete) {
    if (isDoneColumn(column)) return false;
  }

  const query = filter.query.trim().toLowerCase();
  if (query) {
    const haystack = [
      task.title,
      task.description,
      task.key ?? "",
      task.assigneeLabel ?? "",
      ...(task.acceptanceCriteria ?? []),
      ...task.subtasks.map((s) => s.title),
    ]
      .join(" ")
      .toLowerCase();
    if (!haystack.includes(query)) return false;
  }

  return true;
}

export function computeFilteredBoard(board: Board, filter: BoardFilter) {
  const active = hasActiveFilter(filter);
  const matchedTaskIds = new Set<string>();
  const matchedTaskKeys: string[] = [];
  let totalTaskCount = 0;

  for (const column of board.columns) {
    for (const task of column.tasks) {
      totalTaskCount += 1;
      if (!active || matchesBoardFilter(task, column, board, filter)) {
        matchedTaskIds.add(task.id);
        if (task.key) matchedTaskKeys.push(task.key);
      }
    }
  }

  return {
    active,
    totalTaskCount,
    matchedTaskCount: matchedTaskIds.size,
    matchedTaskIds,
    matchedTaskKeys,
  };
}

export function resolveTaskReference(
  board: Board,
  reference: string,
): { task: Task; column: Column } | null {
  const raw = reference.trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();

  for (const column of board.columns) {
    for (const task of column.tasks) {
      if (task.id === raw) return { task, column };
    }
  }
  for (const column of board.columns) {
    for (const task of column.tasks) {
      if (task.key && task.key.toLowerCase() === lower) {
        return { task, column };
      }
    }
  }
  for (const column of board.columns) {
    for (const task of column.tasks) {
      if (task.title.trim().toLowerCase() === lower) {
        return { task, column };
      }
    }
  }
  return null;
}
