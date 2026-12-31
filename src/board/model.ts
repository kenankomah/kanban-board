import { z } from "zod";
import {
  actorTypeSchema,
  deriveKeyPrefix,
  isValidKeyPrefix,
  normalizeKeyPrefix,
  resolveUniqueKeyPrefix,
  taskPrioritySchema,
  workflowCategorySchema,
} from "../../shared/contracts";
import data from "./data.json";

const name = z.string().trim().min(1);
const subtask = z.object({ id: name, title: name, isCompleted: z.boolean() });
const task = z.object({
  id: name,
  key: name.optional(),
  title: name,
  description: z.string(),
  priority: taskPrioritySchema.optional(),
  assigneeType: actorTypeSchema.nullable().optional(),
  assigneeId: z.string().nullable().optional(),
  assigneeLabel: z.string().nullable().optional(),
  claimedAt: z.string().nullable().optional(),
  acceptanceCriteria: z.array(z.string()).optional(),
  dependsOnTaskIds: z.array(z.string()).optional(),
  subtasks: z.array(subtask),
});
const column = z.object({
  id: name,
  name,
  category: workflowCategorySchema.optional(),
  tasks: z.array(task),
});
const boardSchema = z.object({
  id: name,
  name,
  keyPrefix: name.optional(),
  revision: z.number().int().min(1).optional(),
  columns: z.array(column),
});
export const workspaceSchema = z
  .object({ boards: z.array(boardSchema), activeId: name.nullable() })
  .refine(({ boards, activeId }) => {
    const ids = new Set<string>();
    function unique({ id }: { id: string }) {
      if (ids.has(id)) return false;
      ids.add(id);
      return true;
    }
    return (
      (boards.length
        ? boards.some((b) => b.id === activeId)
        : activeId === null) &&
      boards.every(
        (b) =>
          unique(b) &&
          b.columns.every(
            (c) =>
              unique(c) &&
              c.tasks.every((t) => unique(t) && t.subtasks.every(unique)),
          ),
      )
    );
  });

export type Workspace = z.infer<typeof workspaceSchema>;
export type Board = z.infer<typeof boardSchema>;
export type Column = z.infer<typeof column>;
export type Task = z.infer<typeof task>;
export type Subtask = z.infer<typeof subtask>;
export function getTaskProgress(task: Task) {
  return {
    completed: task.subtasks.filter((s) => s.isCompleted).length,
    total: task.subtasks.length,
  };
}

export function columnKey(name: string) {
  return name.trim().normalize("NFKC").toLowerCase();
}

export function duplicateColumnIndex(names: string[]) {
  const seen = new Set<string>();
  return names.findIndex((name) => {
    const key = columnKey(name);
    if (key && seen.has(key)) return true;
    seen.add(key);
    return false;
  });
}

export type BoardDraft = Pick<Board, "id" | "name"> & {
  keyPrefix?: string;
  columns: Pick<Column, "id" | "name">[];
};

// Deterministic seed IDs keep the server render and the first browser render identical.
export function seedWorkspace(seed: typeof data): Workspace {
  const boards = seed.boards.map(({ name, columns }, i) => ({
    id: "b" + i,
    name,
    columns: columns.map(({ name, tasks }, j) => ({
      id: [i, j].join("-"),
      name,
      tasks: tasks.map(({ title, description, subtasks }, k) => ({
        id: [i, j, k].join("-"),
        title,
        description,
        subtasks: subtasks.map((s, l) => ({
          ...s,
          id: [i, j, k, l].join("-"),
        })),
      })),
    })),
  }));
  return workspaceSchema.parse({ boards, activeId: boards[0]?.id ?? null });
}
export const initialWorkspace = seedWorkspace(data);

export type Action =
  | { type: "select"; id: string }
  | { type: "deleteBoard"; id: string }
  | { type: "saveBoard"; board: BoardDraft }
  | { type: "saveTask"; task: Task; to: string }
  | { type: "move"; id: string; to: string; index?: number }
  | { type: "deleteTask"; id: string }
  | { type: "toggle"; id: string; subtaskId: string };

export function locate(board: Board, id: string) {
  for (const column of board.columns) {
    const task = column.tasks.find((t) => t.id === id);
    if (task) return { column, task };
  }
}

export function saveBoardPreserveMeta(
  previous: Board | undefined,
  draft: BoardDraft,
  existingBoards: readonly Board[] = [],
): Board {
  const columnsById = new Map(previous?.columns.map((c) => [c.id, c]));
  const { keyPrefix: draftKeyPrefix, ...restDraft } = draft;
  let resolvedKeyPrefix: string | undefined;
  if (previous) {
    // Preserve existing prefix (and therefore existing task keys) when renaming a board.
    resolvedKeyPrefix = previous.keyPrefix;
  } else {
    const usedPrefixes = existingBoards.map(
      (b) => b.keyPrefix ?? deriveKeyPrefix(b.name),
    );
    const basePrefix =
      draftKeyPrefix && isValidKeyPrefix(draftKeyPrefix)
        ? normalizeKeyPrefix(draftKeyPrefix)
        : deriveKeyPrefix(draft.name);
    resolvedKeyPrefix = resolveUniqueKeyPrefix(basePrefix, usedPrefixes);
  }
  return {
    ...(previous?.revision !== undefined
      ? { revision: previous.revision }
      : {}),
    ...(resolvedKeyPrefix !== undefined
      ? { keyPrefix: resolvedKeyPrefix }
      : {}),
    ...restDraft,
    columns: draft.columns.map((c) => {
      const existing = columnsById.get(c.id);
      return {
        ...(existing?.category !== undefined
          ? { category: existing.category }
          : {}),
        ...c,
        tasks: existing?.tasks ?? [],
      };
    }),
  };
}

function saveBoard(state: Workspace, draft: BoardDraft): Workspace {
  const previous = state.boards.find((b) => b.id === draft.id);
  const board = saveBoardPreserveMeta(previous, draft, state.boards);
  return {
    activeId: board.id,
    boards: previous
      ? state.boards.map((b) => (b === previous ? board : b))
      : [...state.boards, board],
  };
}

function updateActive(
  state: Workspace,
  change: (board: Board) => Board,
): Workspace {
  const current = state.boards.find((b) => b.id === state.activeId);
  if (!current) return state;
  const updated = change(current);
  return updated === current
    ? state
    : {
        ...state,
        boards: state.boards.map((b) => (b === current ? updated : b)),
      };
}

function replaceTasks(board: Board, column: Column, tasks: Task[]): Board {
  return {
    ...board,
    columns: board.columns.map((c) =>
      c === column ? { ...column, tasks } : c,
    ),
  };
}

// A move supplies a destination index. An edit preserves position within its column.
function placeTask(
  board: Board,
  task: Task,
  to: string,
  index?: number,
): Board {
  const destination = board.columns.find((c) => c.id === to);
  if (!destination) return board;
  const source = locate(board, task.id)?.column;
  const same = source === destination;
  const tasks = same
    ? destination.tasks.filter((t) => t.id !== task.id)
    : [...destination.tasks];
  const position =
    index ??
    (same
      ? destination.tasks.findIndex((t) => t.id === task.id)
      : tasks.length);
  tasks.splice(position, 0, task);
  const result =
    source && !same
      ? replaceTasks(
          board,
          source,
          source.tasks.filter((t) => t.id !== task.id),
        )
      : board;
  return replaceTasks(result, destination, tasks);
}

function toggleSubtask(board: Board, id: string, subtaskId: string): Board {
  const found = locate(board, id);
  if (!found) return board;
  const { task, column } = found;
  const subtasks = task.subtasks.map((s) =>
    s.id === subtaskId ? { ...s, isCompleted: !s.isCompleted } : s,
  );
  return replaceTasks(
    board,
    column,
    column.tasks.map((t) => (t === task ? { ...task, subtasks } : t)),
  );
}

export function reducer(state: Workspace, action: Action): Workspace {
  switch (action.type) {
    case "select":
      return state.boards.some((b) => b.id === action.id)
        ? { ...state, activeId: action.id }
        : state;
    case "deleteBoard": {
      const boards = state.boards.filter((b) => b.id !== action.id);
      return {
        boards,
        activeId:
          state.activeId === action.id
            ? (boards[0]?.id ?? null)
            : state.activeId,
      };
    }
    case "saveBoard":
      return saveBoard(state, action.board);
    case "saveTask":
      return updateActive(state, (b) => placeTask(b, action.task, action.to));
    case "move":
      return updateActive(state, (b) => {
        const found = locate(b, action.id);
        return found ? placeTask(b, found.task, action.to, action.index) : b;
      });
    case "deleteTask":
      return updateActive(state, (b) => {
        const found = locate(b, action.id);
        return found
          ? replaceTasks(
              b,
              found.column,
              found.column.tasks.filter((t) => t.id !== action.id),
            )
          : b;
      });
    case "toggle":
      return updateActive(state, (b) =>
        toggleSubtask(b, action.id, action.subtaskId),
      );
    default:
      return action satisfies never;
  }
}
