import { test, expect } from "vitest";
import {
  initialWorkspace,
  workspaceSchema,
  columnKey,
  getTaskProgress,
} from "../../src/board/model";
import { parseWorkspace, appendCopies } from "../../src/board/backup";

test("legacy selections and backups without a selection both load", () => {
  const old = { ...initialWorkspace, activeId: initialWorkspace.boards[1].id };
  expect(parseWorkspace(JSON.stringify(old))).toEqual(old);
  expect(
    parseWorkspace(JSON.stringify({ version: 1, boards: old.boards })),
  ).toEqual(initialWorkspace);
  expect(parseWorkspace('{"boards":[]}')).toEqual({
    boards: [],
    activeId: null,
  });
  expect(() => parseWorkspace('{"version":2,"boards":[]}')).toThrow();
});
test("repeated imports mint unique IDs throughout the tree and preserve progress", () => {
  const once = appendCopies(initialWorkspace, initialWorkspace.boards);
  const twice = appendCopies(once, initialWorkspace.boards);
  expect(workspaceSchema.parse(twice).boards).toHaveLength(9);
  expect(twice.boards[6].name).toBe("Platform Launch (copy 2)");
  expect(twice.boards[0]).toBe(initialWorkspace.boards[0]);
  expect(getTaskProgress(twice.boards[6].columns[0].tasks[0])).toEqual({
    completed: 1,
    total: 3,
  });
});
test("copy names fill gaps and skip numbers claimed earlier in the import", () => {
  const boards = (names: string[]) =>
    names.map((name, i) => ({ id: String(i), name, columns: [] }));
  const current = boards(["Plan", "Plan (copy 1)", "Plan (copy 3)"]);
  const incoming = boards([
    "Plan",
    "Art",
    "Plan (copy 4)",
    "Plan",
    "Art",
    "Plan (copy 1)",
  ]);
  const result = appendCopies({ boards: current, activeId: "0" }, incoming);
  expect(
    result.boards.slice(current.length).map((board) => board.name),
  ).toEqual([
    "Plan (copy 2)",
    "Art",
    "Plan (copy 4)",
    "Plan (copy 5)",
    "Art (copy 1)",
    "Plan (copy 1) (copy 1)",
  ]);
});

test("large batches of identical names get consecutive copy numbers", () => {
  const incoming = Array.from({ length: 8000 }, (_, i) => ({
    id: String(i),
    name: "Project",
    columns: [],
  }));
  const result = appendCopies({ boards: [], activeId: null }, incoming);
  expect(result.boards.map((board) => board.name)).toEqual(
    incoming.map((_, i) => (i === 0 ? "Project" : `Project (copy ${i})`)),
  );
});

test("canonical names ignore case, compatibility forms and surrounding whitespace", () => {
  expect(columnKey("  ToDo  ")).toBe(columnKey("ＴＯＤＯ"));
});
