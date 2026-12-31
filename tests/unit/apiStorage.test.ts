import { afterEach, expect, test, vi } from "vitest";
import { ApiWorkspaceStore } from "../../src/board/apiStorage";
import type { BoardDto, WorkspaceRoleDto } from "../../shared/contracts";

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
          priority: "medium",
          assigneeType: null,
          assigneeId: null,
          assigneeLabel: null,
          claimedAt: null,
          acceptanceCriteria: [],
          dependsOnTaskIds: [],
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

function makeAuthSession(role: WorkspaceRoleDto = "owner") {
  return {
    user: { id: "u1", email: "alice@folio.local", name: "Alice" },
    workspaces: [
      {
        id: "w1",
        slug: "demo-local",
        name: "Demo",
        role,
        boardCount: 1,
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
    if (url.endsWith("/auth/me") && init?.method === "GET") {
      return jsonResponse(makeAuthSession("owner"));
    }
    if (url.includes("/boards") && init?.method === "GET") {
      return jsonResponse({
        workspace: { id: "w1", slug: "demo-local", name: "Demo", role: "owner" },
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
    if (url.endsWith("/auth/me") && init?.method === "GET") {
      return jsonResponse(makeAuthSession("editor"));
    }
    if (url.includes("/boards") && init?.method === "GET") {
      return jsonResponse({
        workspace: {
          id: "w1",
          slug: "demo-local",
          name: "Demo",
          role: "editor",
        },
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
    if (url.endsWith("/auth/me") && init?.method === "GET") {
      return jsonResponse(makeAuthSession("owner"));
    }
    if (url.includes("/boards") && init?.method === "GET") {
      return jsonResponse({
        workspace: { id: "w1", slug: "demo-local", name: "Demo", role: "owner" },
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

  store.dispatch({
    type: "saveTask",
    to: "temp-c1",
    task: { id: "temp-t1", title: "Task srv-t1", description: "", subtasks: [] },
  });
  await vi.waitFor(() => expect(store.getSnapshot().status).toBe("ready"));
  expect(store.getWorkspace().boards[0].columns[0].tasks[0].id).toBe("srv-t1");
});

test("ApiWorkspaceStore transitions to unauthenticated on 401 and blocks viewer writes locally", async () => {
  setupWindow();
  const rev1 = makeBoardDto(1, ["t1"]);
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/auth/me") && init?.method === "GET") {
      return jsonResponse({ message: "Authentication is required." }, 401);
    }
    if (url.endsWith("/auth/login") && init?.method === "POST") {
      return jsonResponse(makeAuthSession("viewer"));
    }
    if (url.includes("/boards") && init?.method === "GET") {
      return jsonResponse({
        workspace: {
          id: "w1",
          slug: "demo-local",
          name: "Demo",
          role: "viewer",
        },
        boards: [rev1],
      });
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);

  const store = new ApiWorkspaceStore("http://127.0.0.1:4000");
  store.connect();
  await vi.waitFor(() =>
    expect(store.getSnapshot().auth?.status).toBe("unauthenticated"),
  );

  await store.login({ email: "viewer@folio.local", password: "password123" });
  expect(store.getSnapshot().auth?.activeRole).toBe("viewer");

  store.dispatch({ type: "move", id: "t1", to: "c2" });
  expect(store.getSnapshot().status).toBe("failed");
  expect(store.getSnapshot().errorMessage).toContain("read-only");
});

test("ApiWorkspaceStore reconciles live Socket.IO events, ignores duplicates/older revisions, refetches on gaps, and handles revocation", async () => {
  setupWindow();
  const rev1 = makeBoardDto(1, ["t1"]);
  const rev2 = makeBoardDto(2, ["t1", "t2"]);
  const rev5 = makeBoardDto(5, ["t1", "t2", "t3"]);
  let getBoardCalls = 0;

  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/auth/me") && init?.method === "GET") {
      return jsonResponse(makeAuthSession("editor"));
    }
    if (url.includes("/boards/b1") && init?.method === "GET") {
      getBoardCalls += 1;
      return jsonResponse(rev5);
    }
    if (url.includes("/boards") && init?.method === "GET") {
      return jsonResponse({
        workspace: {
          id: "w1",
          slug: "demo-local",
          name: "Demo",
          role: "editor",
        },
        boards: [rev1],
      });
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);

  const store = new ApiWorkspaceStore("http://127.0.0.1:4000", {
    enableRealtime: false,
  });
  store.connect();
  await vi.waitFor(() => expect(store.getSnapshot().status).toBe("ready"));
  expect(store.getWorkspace().boards[0].revision).toBe(1);

  const receivedRealtime: string[] = [];
  const unsub = store.subscribeRealtimeEvents((ev) => {
    receivedRealtime.push(ev.eventId);
  });

  // 1. Sequential live update (rev 1 -> rev 2) applies immediately
  store.applyRealtimeEvent({
    eventId: "ev-2",
    workspaceId: "w1",
    boardId: "b1",
    boardRevision: 2,
    action: "task.created",
    actorType: "agent",
    actorLabel: "Cursor Agent",
    createdAt: "2026-12-30T00:01:00.000Z",
    payload: { board: rev2 },
  });
  expect(store.getWorkspace().boards[0].revision).toBe(2);
  expect(store.getWorkspace().boards[0].columns[0].tasks).toHaveLength(2);

  // 2. Duplicate eventId is ignored
  store.applyRealtimeEvent({
    eventId: "ev-2",
    workspaceId: "w1",
    boardId: "b1",
    boardRevision: 2,
    action: "task.created",
    actorType: "agent",
    actorLabel: "Cursor Agent",
    createdAt: "2026-12-30T00:01:00.000Z",
    payload: { board: rev1 },
  });
  expect(store.getWorkspace().boards[0].revision).toBe(2);
  expect(receivedRealtime).toEqual(["ev-2"]);

  // 3. Stale/older revision (rev 1) with new eventId is ignored
  store.applyRealtimeEvent({
    eventId: "ev-stale",
    workspaceId: "w1",
    boardId: "b1",
    boardRevision: 1,
    action: "task.updated",
    actorType: "user",
    actorLabel: "Alice",
    createdAt: "2026-12-30T00:00:30.000Z",
    payload: { board: rev1 },
  });
  expect(store.getWorkspace().boards[0].revision).toBe(2);

  // 4. Revision gap (rev 2 -> rev 5) triggers authoritative REST getBoard refetch
  store.applyRealtimeEvent({
    eventId: "ev-5",
    workspaceId: "w1",
    boardId: "b1",
    boardRevision: 5,
    action: "task.created",
    actorType: "user",
    actorLabel: "Alice",
    createdAt: "2026-12-30T00:02:00.000Z",
    payload: {},
  });
  await vi.waitFor(() =>
    expect(store.getWorkspace().boards[0].revision).toBe(5),
  );
  expect(getBoardCalls).toBe(1);
  expect(store.getWorkspace().boards[0].columns[0].tasks).toHaveLength(3);

  // 5. Role downgrade and membership revocation take effect immediately
  store.handleAccessRevoked({
    workspaceId: "w1",
    userId: "u1",
    reason: "role_changed",
    role: "viewer",
  });
  expect(store.getSnapshot().auth?.activeRole).toBe("viewer");

  store.handleAccessRevoked({
    workspaceId: "w1",
    userId: "u1",
    reason: "membership_removed",
  });
  expect(store.getSnapshot().auth?.activeWorkspaceId).toBeNull();
  expect(store.getWorkspace().boards).toHaveLength(0);

  unsub();
});
