import { afterEach, expect, test, vi } from "vitest";
import { WorkspaceStore } from "../../src/board/storage";
import { initialWorkspace } from "../../src/board/model";

afterEach(() => {
  vi.unstubAllGlobals();
});

// Hold writes until the test releases the browser lock. No storage events are
// delivered here, so correctness depends on checking the revision at commit.
function setup() {
  const queue: Array<() => void> = [];
  const storage = new Map<string, string>();
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: vi.fn() });

  const getItem = (key: string) => storage.get(key) ?? null;
  const setItem = vi.fn((key: string, value: string) =>
    storage.set(key, value),
  );
  vi.stubGlobal("localStorage", { getItem, setItem });
  vi.stubGlobal("navigator", {
    locks: {
      request: <T>(_key: string, write: () => T) =>
        new Promise<T>((resolve) => {
          queue.push(() => resolve(write()));
        }),
    },
  });
  const store = new WorkspaceStore();
  store.connect();
  return { store, queue, setItem, storage };
}
const [todo, doing] = initialWorkspace.boards[0].columns;
const [first, second] = todo.tasks;

test("a queued repair adopts another tab's repair before the storage event", async () => {
  const { storage, queue, setItem } = setup();
  const key = "kanban.workspace.v1";
  storage.set(key, "broken");
  const other = new WorkspaceStore();
  other.connect();
  expect(other.getSnapshot().status).toBe("invalid");
  const repair = other.recover();
  storage.set(key, JSON.stringify({ boards: [] }));
  queue[0]();
  expect(await repair).toBe(true);
  expect(other.getSnapshot().status).toBe("ready");
  expect(other.getWorkspace().boards).toEqual([]);
  expect(setItem).not.toHaveBeenCalled();
});

test("rapid edits share one pending save and include both changes", () => {
  const { store, queue, setItem } = setup();
  for (const task of [first, second])
    store.dispatch({ type: "move", id: task.id, to: doing.id });
  expect(queue).toHaveLength(1);
  queue[0]();
  expect(setItem).toHaveBeenCalledTimes(1);
  const saved = JSON.parse(setItem.mock.calls[0][1]);
  expect(saved.boards[0].columns[1].tasks.slice(-2)).toEqual([first, second]);
  expect(saved.revision).toBeTruthy();
  expect(saved).not.toHaveProperty("activeId");
  expect(store.getSnapshot().status).toBe("ready");
});

test("simultaneous writers cannot overwrite a revision before the storage event arrives", () => {
  const { store, queue, setItem } = setup();
  const other = new WorkspaceStore();
  other.connect();
  store.dispatch({ type: "deleteTask", id: first.id });
  other.dispatch({ type: "deleteTask", id: second.id });
  queue.forEach((commit) => commit());
  expect(setItem).toHaveBeenCalledTimes(1);
  expect(other.getSnapshot().status).toBe("conflict");
  expect(other.getWorkspace().boards[0].columns[0].tasks).toContain(first);
  expect(store.getWorkspace().boards[0].columns[0].tasks).toContain(second);
});
