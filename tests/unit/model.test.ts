import { expect, test } from "vitest";
import {
  initialWorkspace as state,
  reducer,
  seedWorkspace,
  workspaceSchema,
  locate,
} from "../../src/board/model";
import large from "../fixtures/large-board.json";

const board = state.boards[0];
const [todo, doing, done] = board.columns;
const first = todo.tasks[0];

test("removing the first column and renaming the next preserves both remaining task lists", () => {
  const next = reducer(state, {
    type: "saveBoard",
    board: {
      id: board.id,
      name: board.name,
      columns: [{ id: doing.id, name: "Active" }, done],
    },
  });
  expect(next.boards[0].columns).toEqual([{ ...doing, name: "Active" }, done]);
  expect(board.columns).toHaveLength(3);
});

test("moves only the requested task even with duplicate titles", () => {
  const copy = { ...first, id: "copy", subtasks: [] };
  const before = reducer(state, { type: "saveTask", task: copy, to: todo.id });
  const next = reducer(before, {
    type: "move",
    id: copy.id,
    to: doing.id,
    index: 0,
  });
  expect(next.boards[0].columns[0].tasks).toEqual(todo.tasks);
  expect(next.boards[0].columns[1].tasks[0]).toEqual(copy);
  expect(before.boards[0].columns[0].tasks.at(-1)).toEqual(copy);
});

test("an edit after dragging keeps the new position and column", () => {
  const moved = reducer(state, {
    type: "move",
    id: first.id,
    to: done.id,
    index: 2,
  });
  const task = { ...first, title: "Edited" };
  const edited = reducer(moved, { type: "saveTask", task, to: done.id });
  expect(edited.boards[0].columns[2].tasks[2]).toEqual(task);
  expect(locate(edited.boards[0], first.id)?.column.id).toBe(done.id);
  expect(locate(state.boards[0], first.id)?.column.id).toBe(todo.id);
});

test("reorders within a column and ignores a missing destination", () => {
  const next = reducer(state, {
    type: "move",
    id: first.id,
    to: todo.id,
    index: 2,
  });
  expect(next.boards[0].columns[0].tasks[2]).toBe(first);
  expect(reducer(next, { type: "move", id: first.id, to: "missing" })).toEqual(
    next,
  );
});

test("toggling and deleting do not mutate the previous snapshot", () => {
  const sub = first.subtasks[0];
  const was = sub.isCompleted;
  const next = reducer(state, {
    type: "toggle",
    id: first.id,
    subtaskId: sub.id,
  });
  expect(locate(next.boards[0], first.id)?.task.subtasks[0].isCompleted).toBe(
    !was,
  );
  expect(sub.isCompleted).toBe(was);
  expect(
    locate(
      reducer(next, { type: "deleteTask", id: first.id }).boards[0],
      first.id,
    ),
  ).toBeUndefined();
  expect(locate(next.boards[0], first.id)).toBeDefined();
});

test("last board deletion leaves a valid empty workspace", () => {
  const empty = state.boards.reduce(
    (s, b) => reducer(s, { type: "deleteBoard", id: b.id }),
    state,
  );
  expect(workspaceSchema.parse(empty)).toEqual({ activeId: null, boards: [] });
});

test("validates saved sessions and rejects duplicate identities", () => {
  expect(seedWorkspace(large).boards[0].columns).toHaveLength(6);
  expect(
    workspaceSchema.safeParse({ ...state, boards: [board, board] }).success,
  ).toBe(false);
  expect(
    workspaceSchema.safeParse({ ...state, activeId: "unknown" }).success,
  ).toBe(false);
});
