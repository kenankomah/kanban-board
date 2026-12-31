import { afterEach, describe, expect, it, vi } from "vitest";
import {
  boardKeyPrefixSchema,
  createBoardInputSchema,
  deriveKeyPrefix,
  extractPrefixFromTaskKey,
  isValidKeyPrefix,
  normalizeKeyPrefix,
  resolveUniqueKeyPrefix,
  type BoardDto,
} from "../../shared/contracts";
import { extractTaskKeys } from "../../shared/github-utils";
import { ApiWorkspaceStore } from "../../src/board/apiStorage";
import { appendCopies } from "../../src/board/backup";
import {
  initialWorkspace,
  reducer,
  type Workspace,
} from "../../src/board/model";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Workspace-wide unique board prefixes (unit)", () => {
  it("derives prefixes consistently across multi-word, single-word, and punctuation names", () => {
    expect(deriveKeyPrefix("Platform Launch")).toBe("PL");
    expect(deriveKeyPrefix("Product Launch")).toBe("PL");
    expect(deriveKeyPrefix("Payment Logic")).toBe("PL");
    expect(deriveKeyPrefix("Build Web App")).toBe("BWA");
    expect(deriveKeyPrefix("Roadmap")).toBe("ROA");
    expect(deriveKeyPrefix("!!!")).toBe("KAN");
  });

  it("normalizes and validates custom board prefixes", () => {
    expect(normalizeKeyPrefix("  pay2  ")).toBe("PAY2");
    expect(isValidKeyPrefix("pl")).toBe(true);
    expect(isValidKeyPrefix("ABCDEFGHIJKL")).toBe(true);
    expect(isValidKeyPrefix("")).toBe(false);
    expect(isValidKeyPrefix("ABCDEFGHIJKLM")).toBe(false);
    expect(isValidKeyPrefix("PL-1")).toBe(false);
    expect(isValidKeyPrefix("PAY MENT")).toBe(false);

    expect(boardKeyPrefixSchema.parse("  pay ")).toBe("PAY");
    expect(boardKeyPrefixSchema.safeParse("bad-prefix").success).toBe(false);

    const parsed = createBoardInputSchema.parse({
      name: "Payment Logic",
      keyPrefix: "pay",
      columns: [{ name: "Todo" }],
    });
    expect(parsed.keyPrefix).toBe("PAY");
  });

  it("resolves prefix collisions deterministically (PL -> PL2 -> PL3) and respects max length", () => {
    const used: string[] = [];

    const first = resolveUniqueKeyPrefix(deriveKeyPrefix("Platform Launch"), used);
    expect(first).toBe("PL");
    used.push(first);

    const second = resolveUniqueKeyPrefix(deriveKeyPrefix("Product Launch"), used);
    expect(second).toBe("PL2");
    used.push(second);

    const third = resolveUniqueKeyPrefix(deriveKeyPrefix("Payment Logic"), used);
    expect(third).toBe("PL3");
    used.push(third);

    // Case-insensitive collision detection & gap filling
    expect(resolveUniqueKeyPrefix("pl", ["pl", "Pl3"])).toBe("PL2");
    expect(resolveUniqueKeyPrefix("pl", ["PL2"])).toBe("PL");

    // 12-char boundary truncation when appending numeric suffixes
    const maxBase = "ABCDEFGHIJKL";
    const suffixed = resolveUniqueKeyPrefix(maxBase, [maxBase]);
    expect(suffixed).toBe("ABCDEFGHIJK2");
    expect(suffixed.length).toBe(12);

    const tenUsed = [
      maxBase,
      ...Array.from({ length: 8 }, (_, i) => `ABCDEFGHIJK${i + 2}`),
    ];
    const tenth = resolveUniqueKeyPrefix(maxBase, tenUsed);
    expect(tenth).toBe("ABCDEFGHIJ10");
    expect(tenth.length).toBe(12);
  });

  it("extracts prefixes from task keys and matches both current and historical prefixes in GitHub texts", () => {
    expect(extractPrefixFromTaskKey("PL-1")).toBe("PL");
    expect(extractPrefixFromTaskKey("PL2-42")).toBe("PL2");
    expect(extractPrefixFromTaskKey(" pl-9 ")).toBe("PL");
    expect(extractPrefixFromTaskKey("NOHYPHEN")).toBeNull();
    expect(extractPrefixFromTaskKey("PL-")).toBeNull();
    expect(extractPrefixFromTaskKey("-1")).toBeNull();
    expect(extractPrefixFromTaskKey("PL-0")).toBeNull();
    expect(extractPrefixFromTaskKey("PL-abc")).toBeNull();
    expect(extractPrefixFromTaskKey("A-B-1")).toBeNull();
    expect(extractPrefixFromTaskKey("BAD KEY-1")).toBeNull();
    expect(extractPrefixFromTaskKey(null)).toBeNull();
    expect(extractPrefixFromTaskKey(undefined)).toBeNull();

    const keys = extractTaskKeys(
      [
        "feat: migrate PL-1 and implement PL2-3",
        "branch feat/pl-2-legacy-and-pl2-4",
        "ignore OTHER-9, XPL-1, XPL2-3, and PL-0",
      ],
      ["PL2", "PL"],
    );

    expect(keys).toEqual(["PL2-3", "PL-1", "PL2-4", "PL-2"]);
  });

  it("auto-resolves collisions in local model reducer and preserves keyPrefix on board rename", () => {
    let state: Workspace = { boards: [], activeId: null };

    state = reducer(state, {
      type: "saveBoard",
      board: {
        id: "b1",
        name: "Platform Launch",
        columns: [{ id: "c1", name: "Todo" }],
      },
    });
    state = reducer(state, {
      type: "saveBoard",
      board: {
        id: "b2",
        name: "Product Launch",
        columns: [{ id: "c2", name: "Todo" }],
      },
    });
    state = reducer(state, {
      type: "saveBoard",
      board: {
        id: "b3",
        name: "Payment Logic",
        keyPrefix: "PAY",
        columns: [{ id: "c3", name: "Todo" }],
      },
    });

    expect(state.boards.map((b) => b.keyPrefix)).toEqual(["PL", "PL2", "PAY"]);

    // Add a task with an explicit key and rename the board -> prefix and task key remain intact
    state = reducer(state, { type: "select", id: "b1" });
    state = reducer(state, {
      type: "saveTask",
      to: "c1",
      task: {
        id: "t1",
        key: "PL-1",
        title: "Build authentication",
        description: "",
        subtasks: [],
      },
    });

    state = reducer(state, {
      type: "saveBoard",
      board: {
        id: "b1",
        name: "Core Infrastructure",
        columns: [{ id: "c1", name: "Todo" }],
      },
    });

    const renamed = state.boards.find((b) => b.id === "b1")!;
    expect(renamed.name).toBe("Core Infrastructure");
    expect(renamed.keyPrefix).toBe("PL");
    expect(renamed.columns[0].tasks[0].key).toBe("PL-1");
  });

  it("assigns workspace-unique prefixes when copying boards via backup appendCopies", () => {
    const copied = appendCopies(initialWorkspace, [
      { ...initialWorkspace.boards[0], name: "Product Launch", keyPrefix: undefined },
      { ...initialWorkspace.boards[0], name: "Payment Logic", keyPrefix: undefined },
    ]);
    const prefixes = copied.boards.map((b) => b.keyPrefix ?? deriveKeyPrefix(b.name));
    expect(new Set(prefixes).size).toBe(prefixes.length);
    expect(prefixes.slice(-2)).toEqual(["PL2", "PL3"]);
  });

  it("ApiWorkspaceStore forwards custom keyPrefix on createBoard and omits it when auto-assigned", async () => {
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: vi.fn() });

    const createBodies: Array<Record<string, unknown>> = [];
    const now = "2026-12-31T00:00:00.000Z";
    const makeCreatedDto = (
      id: string,
      name: string,
      keyPrefix: string,
    ): BoardDto => ({
      id,
      name,
      keyPrefix,
      revision: 1,
      createdAt: now,
      updatedAt: now,
      columns: [{ id: `${id}-c1`, name: "Todo", category: "todo", tasks: [] }],
    });

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/auth/me")) {
        return new Response(
          JSON.stringify({
            user: { id: "u1", email: "alice@folio.local", name: "Alice" },
            workspaces: [
              { id: "w1", slug: "ws", name: "WS", role: "owner", boardCount: 0 },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/boards") && init?.method === "GET") {
        return new Response(
          JSON.stringify({
            workspace: { id: "w1", slug: "ws", name: "WS", role: "owner" },
            boards: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/boards") && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        createBodies.push(body);
        const idx = createBodies.length;
        const prefix =
          typeof body.keyPrefix === "string" ? body.keyPrefix : `PL${idx === 1 ? "" : idx}`;
        return new Response(
          JSON.stringify(makeCreatedDto(`srv-${idx}`, String(body.name), prefix)),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const store = new ApiWorkspaceStore("http://127.0.0.1:4000", {
      enableRealtime: false,
    });
    store.connect();
    await vi.waitFor(() => expect(store.getSnapshot().status).toBe("ready"));

    store.dispatch({
      type: "saveBoard",
      board: {
        id: "tmp-1",
        name: "Platform Launch",
        columns: [{ id: "tmp-c1", name: "Todo" }],
      },
    });
    store.dispatch({
      type: "saveBoard",
      board: {
        id: "tmp-2",
        name: "Payment Logic",
        keyPrefix: "PAY",
        columns: [{ id: "tmp-c2", name: "Todo" }],
      },
    });

    await vi.waitFor(() => expect(store.getSnapshot().status).toBe("ready"));
    expect(createBodies).toHaveLength(2);
    expect(createBodies[0]).not.toHaveProperty("keyPrefix");
    expect(createBodies[1]).toMatchObject({
      name: "Payment Logic",
      keyPrefix: "PAY",
    });
  });
});
