import { afterEach, expect, test, vi } from "vitest";
import { ApiWorkspaceStore } from "../../src/board/apiStorage";
import type { BoardDto } from "../../shared/contracts";

function makeBoardDto(revision = 1, todoIds = ["t1", "t2"]): BoardDto {
  const now = "2026-12-30T00:00:00.000Z";
  return {
    id: "b1",
    name: "Platform Launch",
    keyPrefix: "PL",
    revision,
    createdAt: now,
    updatedAt: now,
    columns: [
      {
        id: "c1",
        name: "Todo",
        category: "todo",
        tasks: todoIds.map((id, idx) => ({
          id,
          key: `PL-${idx + 1}`,
          title: `Task ${id}`,
          description: "",
          subtasks: [],
          createdAt: now,
          updatedAt: now,
        })),
      },
      {
        id: "c2",
        name: "Done",
        category: "done",
        tasks: [],
      },
    ],
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function setupWindow() {
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: vi.fn() });
}

test("ApiWorkspaceStore chains rapid moves using each returned revision", async () => {
  setupWindow();
  const rev1 = makeBoardDto(1, ["t1", "t2"]);
  const rev2: BoardDto = {
    ...makeBoardDto(2, ["t2"]),
    columns: [
      { ...rev1.columns[0], tasks: [rev1.columns[0].tasks[1]] },
      { ...rev1.columns[1], tasks: [rev1.columns[0].tasks[0]] },
    ],
  };
  const rev3: BoardDto = {
    ...makeBoardDto(3, []),
    columns: [
      { ...rev1.columns[0], tasks: [] },
      {
        ...rev1.columns[1],
        tasks: [rev1.columns[0].tasks[0], rev1.columns[0].tasks[1]],
      },
    ],
  };

  const moveRevisions: number[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/boards") && init?.method === "GET") {
      return jsonResponse({
        workspace: { id: "w1", slug: "demo-local", name: "Demo" },
        boards: [rev1],
      });
    }
    if (url.includes("/tasks/t1/move")) {
      const body = JSON.parse(String(init?.body));
      moveRevisions.push(body.expectedBoardRevision);
      return jsonResponse(rev2);
    }
    if (url.includes("/tasks/t2/move")) {
      const body = JSON.parse(String(init?.body));
      moveRevisions.push(body.expectedBoardRevision);
      return jsonResponse(rev3);
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);

  const store = new ApiWorkspaceStore("http://127.0.0.1:4000");
  store.connect();
  await vi.waitFor(() => expect(store.getSnapshot().status).toBe("ready"));

  store.dispatch({ type: "move", id: "t1", to: "c2" });
  store.dispatch({ type: "move", id: "t2", to: "c2" });

  await vi.waitFor(() => expect(store.getSnapshot().status).toBe("ready"));
  expect(moveRevisions).toEqual([1, 2]);
  expect(store.getWorkspace().boards[0].revision).toBe(3);
  expect(
    store.getWorkspace().boards[0].columns[1].tasks.map((t) => t.id),
  ).toEqual(["t1", "t2"]);
});

test("ApiWorkspaceStore recovers from failed save via retry and from 409 via discard", async () => {
  setupWindow();
  const rev1 = makeBoardDto(1, ["t1", "t2"]);
  const rev2: BoardDto = {
    ...makeBoardDto(2, ["t2"]),
    columns: [
      { ...rev1.columns[0], tasks: [rev1.columns[0].tasks[1]] },
      { ...rev1.columns[1], tasks: [rev1.columns[0].tasks[0]] },
    ],
  };

  let failFirstMove = true;
  let currentServerBoard = rev1;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/boards") && init?.method === "GET") {
      return jsonResponse({
        workspace: { id: "w1", slug: "demo-local", name: "Demo" },
        boards: [currentServerBoard],
      });
    }
    if (url.includes("/tasks/t1/move")) {
      if (failFirstMove) {
        failFirstMove = false;
        return jsonResponse({ message: "Database temporarily busy" }, 500);
      }
      currentServerBoard = rev2;
      return jsonResponse(rev2);
    }
    if (url.includes("/tasks/t2/move")) {
      const serverRev5 = makeBoardDto(5, ["t2"]);
      currentServerBoard = serverRev5;
      return jsonResponse(
        {
          statusCode: 409,
          error: "Conflict",
          message: "Stale revision",
          latestRevision: 5,
          board: serverRev5,
        },
        409,
      );
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);

  const store = new ApiWorkspaceStore("http://127.0.0.1:4000");
  store.connect();
  await vi.waitFor(() => expect(store.getSnapshot().status).toBe("ready"));

  // Failed move -> failed status -> retry succeeds.
  store.dispatch({ type: "move", id: "t1", to: "c2" });
  await vi.waitFor(() => expect(store.getSnapshot().status).toBe("failed"));
  store.retry();
  await vi.waitFor(() => expect(store.getSnapshot().status).toBe("ready"));
  expect(store.getWorkspace().boards[0].revision).toBe(2);

  // Stale move -> 409 conflict -> discard loads latest server revision.
  store.dispatch({ type: "move", id: "t2", to: "c2" });
  await vi.waitFor(() => expect(store.getSnapshot().status).toBe("conflict"));
  store.discard();
  await vi.waitFor(() => expect(store.getSnapshot().status).toBe("ready"));
  expect(store.getWorkspace().boards[0].revision).toBe(5);
});

test("ApiWorkspaceStore remaps stale temp column IDs captured before POST /boards resolves", async () => {
  setupWindow();
  const createdBoard = makeBoardDto(1, []);
  const afterTask = makeBoardDto(2, ["srv-t1"]);
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/boards") && init?.method === "GET") {
      return jsonResponse({
        workspace: { id: "w1", slug: "demo-local", name: "Demo" },
        boards: [],
      });
    }
    if (url.endsWith("/boards") && init?.method === "POST") {
      return jsonResponse(createdBoard, 201);
    }
    if (url.endsWith("/boards/b1/tasks") && init?.method === "POST") {
      const body = JSON.parse(String(init?.body));
      expect(body.columnId).toBe("c1");
      return jsonResponse({ createdTaskId: "srv-t1", board: afterTask }, 201);
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);

  const store = new ApiWorkspaceStore("http://127.0.0.1:4000");
  store.connect();
  await vi.waitFor(() => expect(store.getSnapshot().status).toBe("ready"));

  store.dispatch({
    type: "saveBoard",
    board: {
      id: "temp-b1",
      name: "Platform Launch",
      columns: [
        { id: "temp-c1", name: "Todo" },
        { id: "temp-c2", name: "Done" },
      ],
    },
  });
  await vi.waitFor(() => expect(store.getSnapshot().status).toBe("ready"));

  // Simulate an open TaskForm submitting with the temporary column ID captured before POST /boards resolved.
  store.dispatch({
    type: "saveTask",
    to: "temp-c1",
    task: { id: "temp-t1", title: "Task srv-t1", description: "", subtasks: [] },
  });
  await vi.waitFor(() => expect(store.getSnapshot().status).toBe("ready"));
  expect(store.getWorkspace().boards[0].columns[0].tasks[0].id).toBe("srv-t1");
});
