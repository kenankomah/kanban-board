import { z } from "zod";
import data from "./data.json";

const name = z.string().trim().min(1);
const subtask = z.object({ id: name, title: name, isCompleted: z.boolean() });
const task = z.object({
  id: name,
  title: name,
  description: z.string(),
  subtasks: z.array(subtask),
});
const column = z.object({ id: name, name, tasks: z.array(task) });
const boardSchema = z.object({ id: name, name, columns: z.array(column) });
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
export type BoardDraft = Pick<Board, "id" | "name"> & {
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
  | { type: "select" | "deleteBoard"; id: string }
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

function updateTasks(
  board: Board,
  action: Exclude<Action, { type: "select" | "deleteBoard" | "saveBoard" }>,
): Board {
  const id = action.type === "saveTask" ? action.task.id : action.id;
  const previous = locate(board, id);
  if (!previous && action.type !== "saveTask") return board;
  const source = previous?.column;
  const destination =
    action.type === "move" || action.type === "saveTask"
      ? board.columns.find((c) => c.id === action.to)
      : source;
  if (!destination) return board;
  const task = action.type === "saveTask" ? action.task : previous?.task;
  if (!task) return board;
  const columns = board.columns.map((column) => {
    if (column !== source && column !== destination) return column;
    if (action.type === "toggle") {
      const subtasks = task.subtasks.map((s) =>
        s.id === action.subtaskId ? { ...s, isCompleted: !s.isCompleted } : s,
      );
      return {
        ...column,
        tasks: column.tasks.map((t) =>
          t.id === id ? { ...task, subtasks } : t,
        ),
      };
    }
    const tasks = column.tasks.filter((t) => t.id !== id);
    if (column === destination && action.type !== "deleteTask") {
      const defaultIndex =
        source === destination
          ? column.tasks.findIndex((t) => t.id === id)
          : tasks.length;
      const index =
        action.type === "move" ? (action.index ?? defaultIndex) : defaultIndex;
      tasks.splice(index, 0, task);
    }
    return { ...column, tasks };
  });
  return { ...board, columns };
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
    case "saveBoard": {
      const draft = action.board;
      const previous = state.boards.find((b) => b.id === draft.id);
      const board = {
        ...draft,
        columns: draft.columns.map((c) => ({
          ...c,
          tasks: previous?.columns.find((old) => old.id === c.id)?.tasks ?? [],
        })),
      };
      return {
        activeId: board.id,
        boards: previous
          ? state.boards.map((b) => (b === previous ? board : b))
          : [...state.boards, board],
      };
    }
    default:
      return {
        ...state,
        boards: state.boards.map((b) =>
          b.id === state.activeId ? updateTasks(b, action) : b,
        ),
      };
  }
}
