import { io, type Socket } from "socket.io-client";
import {
  isValidKeyPrefix,
  normalizeKeyPrefix,
  REALTIME_EVENTS,
  realtimeAccessRevokedSchema,
  realtimeBoardEventSchema,
  type AuthSessionResponse,
  type BoardDto,
  type LoginInput,
  type RealtimeAccessRevokedDto,
  type RealtimeBoardEventDto,
  type RealtimeSubscribeAckDto,
  type RegisterInput,
  type WorkspaceSummaryDto,
} from "../../shared/contracts";
import {
  initialWorkspace,
  locate,
  reducer,
  type Action,
  type Board,
  type BoardDraft,
  type Task,
  type Workspace,
} from "./model";
import {
  ApiConflictError,
  ApiRequestError,
  dtoToBoard,
  KanbanApiClient,
} from "./apiClient";
import type {
  AuthState,
  BoardStore,
  ImportBoardsResult,
  RealtimeStatus,
  StoreSnapshot,
  StoreStatus,
} from "./storeTypes";

const selectionKey = "kanban.selectedBoard";
const workspaceSelectionKey = "kanban.selectedWorkspace";

const checkingAuth: AuthState = {
  status: "checking",
  user: null,
  workspaces: [],
  activeWorkspaceId: null,
  activeRole: null,
};

const unauthenticatedAuth: AuthState = {
  status: "unauthenticated",
  user: null,
  workspaces: [],
  activeWorkspaceId: null,
  activeRole: null,
};

const initialSnapshot: StoreSnapshot = {
  workspace: initialWorkspace,
  status: "loading",
  auth: checkingAuth,
  realtimeStatus: "disconnected",
};

function readSessionValue(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSessionValue(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    /* Selection persistence is optional. */
  }
}

type QueuedOp =
  | {
      kind: "createBoard";
      workspaceId: string;
      tempBoardId: string;
      draft: BoardDraft;
    }
  | { kind: "updateBoard"; boardId: string; draft: BoardDraft }
  | { kind: "deleteBoard"; boardId: string }
  | {
      kind: "createTask";
      boardId: string;
      columnId: string;
      tempTaskId: string;
      task: Task;
    }
  | { kind: "updateTask"; boardId: string; task: Task; columnId: string }
  | {
      kind: "moveTask";
      boardId: string;
      taskId: string;
      targetColumnId: string;
      beforeTaskId: string | null;
    }
  | { kind: "deleteTask"; boardId: string; taskId: string }
  | {
      kind: "toggleSubtask";
      boardId: string;
      taskId: string;
      subtaskId: string;
      isCompleted: boolean;
    };

export class ApiWorkspaceStore implements BoardStore {
  readonly mode = "api" as const;
  readonly apiClient: KanbanApiClient;

  private readonly baseUrl: string;
  private readonly enableRealtime: boolean;
  private snapshot: StoreSnapshot = initialSnapshot;
  private listeners = new Set<() => void>();
  private realtimeListeners = new Set<(event: RealtimeBoardEventDto) => void>();
  private serverBoards: Board[] = [];
  private loaded = false;
  private pendingOps: QueuedOp[] = [];
  private flushing = false;
  private idMap = new Map<string, string>();
  private conflictServerBoard: Board | null = null;
  private socket: Socket | null = null;
  private realtimeStatus: RealtimeStatus = "disconnected";
  private hasConnectedOnce = false;
  private subscribedWorkspaceId: string | null = null;
  private subscribedBoardId: string | null = null;
  private seenEventIds = new Set<string>();
  private refetchingBoards = new Set<string>();

  constructor(
    baseUrl: string,
    options?: { enableRealtime?: boolean },
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.enableRealtime =
      options?.enableRealtime ??
      (typeof window !== "undefined" && typeof document !== "undefined");
    this.apiClient = new KanbanApiClient(baseUrl);
  }

  getWorkspace = () => this.snapshot.workspace;
  getServerWorkspace = () => initialSnapshot.workspace;
  getSnapshot = () => this.snapshot;
  getServerSnapshot = () => initialSnapshot;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  subscribeRealtimeEvents = (
    listener: (event: RealtimeBoardEventDto) => void,
  ) => {
    this.realtimeListeners.add(listener);
    return () => {
      this.realtimeListeners.delete(listener);
    };
  };

  private publish(
    status: StoreStatus,
    workspace = this.snapshot.workspace,
    errorMessage?: string,
    auth: AuthState = this.snapshot.auth ?? checkingAuth,
  ) {
    if (workspace.activeId !== this.snapshot.workspace.activeId) {
      writeSessionValue(selectionKey, workspace.activeId ?? "");
    }
    if (auth.activeWorkspaceId) {
      writeSessionValue(workspaceSelectionKey, auth.activeWorkspaceId);
    }
    this.snapshot = {
      workspace,
      status,
      errorMessage,
      auth,
      realtimeStatus: this.realtimeStatus,
    };
    this.listeners.forEach((listener) => listener());
    this.syncRealtimeConnection();
  }

  private setRealtimeStatus(next: RealtimeStatus) {
    if (this.realtimeStatus === next) return;
    this.realtimeStatus = next;
    this.snapshot = { ...this.snapshot, realtimeStatus: next };
    this.listeners.forEach((listener) => listener());
  }

  private syncRealtimeConnection() {
    if (!this.enableRealtime) return;
    const auth = this.snapshot.auth;
    if (!auth || auth.status !== "authenticated" || !auth.activeWorkspaceId) {
      this.disconnectRealtime();
      return;
    }
    if (!this.socket) {
      this.connectRealtime();
    } else if (this.socket.connected) {
      this.syncRealtimeSubscriptions();
    }
  }

  private connectRealtime() {
    if (!this.enableRealtime || this.socket) return;
    this.setRealtimeStatus("connecting");

    const socket = io(this.baseUrl, {
      withCredentials: true,
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10_000,
    });
    this.socket = socket;

    socket.on("connect", () => {
      const isReconnect = this.hasConnectedOnce;
      this.hasConnectedOnce = true;
      this.subscribedWorkspaceId = null;
      this.subscribedBoardId = null;
      this.setRealtimeStatus("connected");
      this.syncRealtimeSubscriptions();

      // Reconcile any missed mutations after a socket drop/reconnect
      if (isReconnect && this.pendingOps.length === 0) {
        void this.loadFromServer();
      }
    });

    socket.on("disconnect", () => {
      this.subscribedWorkspaceId = null;
      this.subscribedBoardId = null;
      this.setRealtimeStatus("disconnected");
    });

    socket.on("connect_error", () => {
      // REST-only fallback continues working transparently when sockets cannot connect.
      this.setRealtimeStatus("disconnected");
    });

    socket.on(REALTIME_EVENTS.BOARD_EVENT, (raw: unknown) => {
      const parsed = realtimeBoardEventSchema.safeParse(raw);
      if (parsed.success) {
        this.applyRealtimeEvent(parsed.data);
      }
    });

    socket.on(REALTIME_EVENTS.WORKSPACE_EVENT, (raw: unknown) => {
      const parsed = realtimeBoardEventSchema.safeParse(raw);
      if (parsed.success) {
        this.applyRealtimeEvent(parsed.data);
      }
    });

    socket.on(REALTIME_EVENTS.ACCESS_REVOKED, (raw: unknown) => {
      const parsed = realtimeAccessRevokedSchema.safeParse(raw);
      if (parsed.success) {
        this.handleAccessRevoked(parsed.data);
      }
    });
  }

  private disconnectRealtime() {
    if (!this.socket) return;
    this.socket.removeAllListeners();
    this.socket.disconnect();
    this.socket = null;
    this.hasConnectedOnce = false;
    this.subscribedWorkspaceId = null;
    this.subscribedBoardId = null;
    this.setRealtimeStatus("disconnected");
  }

  private syncRealtimeSubscriptions() {
    if (!this.socket || !this.socket.connected) return;
    const workspaceId = this.snapshot.auth?.activeWorkspaceId ?? null;
    const rawBoardId = this.snapshot.workspace.activeId;
    const boardId = rawBoardId ? this.resolveId(rawBoardId) : null;
    const isServerBoard =
      boardId !== null && this.serverBoards.some((b) => b.id === boardId);

    if (workspaceId && workspaceId !== this.subscribedWorkspaceId) {
      this.subscribedWorkspaceId = workspaceId;
      this.socket.emit(
        REALTIME_EVENTS.WORKSPACE_SUBSCRIBE,
        { workspaceId },
        (ack?: RealtimeSubscribeAckDto) => {
          if (ack && !ack.ok) {
            this.subscribedWorkspaceId = null;
          }
        },
      );
    }

    const desiredBoardId = isServerBoard ? boardId : null;
    if (desiredBoardId !== this.subscribedBoardId) {
      const previousBoardId = this.subscribedBoardId;
      if (previousBoardId) {
        this.socket.emit(REALTIME_EVENTS.BOARD_UNSUBSCRIBE, {
          boardId: previousBoardId,
        });
      }
      this.subscribedBoardId = desiredBoardId;
      if (desiredBoardId) {
        this.socket.emit(
          REALTIME_EVENTS.BOARD_SUBSCRIBE,
          { boardId: desiredBoardId },
          (ack?: RealtimeSubscribeAckDto) => {
            if (!ack) return;
            if (!ack.ok) {
              if (this.subscribedBoardId === desiredBoardId) {
                this.subscribedBoardId = null;
              }
              return;
            }
            const localRev = this.serverBoards.find(
              (b) => b.id === desiredBoardId,
            )?.revision;
            if (
              ack.boardRevision !== undefined &&
              localRev !== undefined &&
              ack.boardRevision > localRev &&
              this.pendingOps.length === 0
            ) {
              void this.refetchBoard(desiredBoardId);
            }
          },
        );
      }
    }
  }

  private rememberEventId(eventId: string): boolean {
    if (this.seenEventIds.has(eventId)) return false;
    this.seenEventIds.add(eventId);
    if (this.seenEventIds.size > 500) {
      const oldest = this.seenEventIds.values().next().value;
      if (oldest) this.seenEventIds.delete(oldest);
    }
    return true;
  }

  private async refetchBoard(boardId: string): Promise<void> {
    if (this.refetchingBoards.has(boardId)) return;
    this.refetchingBoards.add(boardId);
    try {
      const freshDto = await this.apiClient.getBoard(boardId);
      const freshBoard = dtoToBoard(freshDto);
      const currentRev = this.serverBoards.find((b) => b.id === boardId)?.revision;
      if (
        currentRev === undefined ||
        (freshBoard.revision ?? 0) >= currentRev
      ) {
        this.applyServerBoard(freshBoard);
      }
    } catch {
      // Ignore transient refetch failures; next reconnect or user action recovers.
    } finally {
      this.refetchingBoards.delete(boardId);
    }
  }

  /**
   * Reconciles a validated real-time event from Socket.IO:
   * - ignores duplicate eventIds
   * - ignores older/stale boardRevisions
   * - refetches authoritative board snapshot on revision gaps
   * - merges live changes without breaking in-flight optimistic ops
   */
  applyRealtimeEvent = (event: RealtimeBoardEventDto): void => {
    const activeWorkspaceId = this.snapshot.auth?.activeWorkspaceId;
    if (activeWorkspaceId && event.workspaceId !== activeWorkspaceId) {
      return;
    }

    if (!this.rememberEventId(event.eventId)) {
      return;
    }

    if (event.action === "board.deleted" || event.payload.deletedBoardId) {
      const deletedId = event.payload.deletedBoardId ?? event.boardId;
      this.serverBoards = this.serverBoards.filter((b) => b.id !== deletedId);
      if (this.pendingOps.length === 0) {
        const currentActive = this.snapshot.workspace.activeId;
        const nextActive =
          currentActive && currentActive !== deletedId
            ? currentActive
            : (this.serverBoards[0]?.id ?? null);
        this.publish("ready", { boards: this.serverBoards, activeId: nextActive });
      }
      this.realtimeListeners.forEach((listener) => listener(event));
      return;
    }

    // Comment-only events do not increment boardRevision; always forward them.
    if (event.action === "task.commented") {
      this.realtimeListeners.forEach((listener) => listener(event));
      return;
    }

    const existingBoard = this.serverBoards.find((b) => b.id === event.boardId);
    const localRev = existingBoard?.revision;

    if (
      event.boardRevision !== null &&
      localRev !== undefined &&
      event.boardRevision <= localRev
    ) {
      if (
        event.boardRevision === localRev &&
        (event.payload.activityEvent || event.payload.comment)
      ) {
        this.realtimeListeners.forEach((listener) => listener(event));
      }
      return;
    }

    if (
      event.boardRevision !== null &&
      localRev !== undefined &&
      event.boardRevision > localRev + 1
    ) {
      void this.refetchBoard(event.boardId);
      this.realtimeListeners.forEach((listener) => listener(event));
      return;
    }

    if (event.payload.board) {
      const updated = dtoToBoard(event.payload.board);
      this.applyServerBoard(updated);
    } else {
      void this.refetchBoard(event.boardId);
    }

    this.realtimeListeners.forEach((listener) => listener(event));
  };

  handleAccessRevoked = (notice: RealtimeAccessRevokedDto): void => {
    const auth = this.snapshot.auth;
    if (!auth || auth.status !== "authenticated") return;
    if (auth.user && notice.userId !== auth.user.id) return;

    if (notice.reason === "role_changed" && notice.role) {
      const updatedWorkspaces = auth.workspaces.map((w) =>
        w.id === notice.workspaceId ? { ...w, role: notice.role! } : w,
      );
      const nextAuth: AuthState = {
        ...auth,
        workspaces: updatedWorkspaces,
        activeRole:
          auth.activeWorkspaceId === notice.workspaceId
            ? notice.role
            : auth.activeRole,
      };
      this.publish(
        this.snapshot.status,
        this.snapshot.workspace,
        this.snapshot.errorMessage,
        nextAuth,
      );
      return;
    }

    if (notice.reason === "membership_removed") {
      const remaining = auth.workspaces.filter(
        (w) => w.id !== notice.workspaceId,
      );
      if (auth.activeWorkspaceId === notice.workspaceId) {
        this.pendingOps = [];
        this.conflictServerBoard = null;
        this.subscribedWorkspaceId = null;
        this.subscribedBoardId = null;
        const nextWs = remaining[0] ?? null;
        const nextAuth: AuthState = {
          ...auth,
          workspaces: remaining,
          activeWorkspaceId: nextWs?.id ?? null,
          activeRole: nextWs?.role ?? null,
        };
        if (nextWs) {
          this.publish(
            "loading",
            { boards: [], activeId: null },
            undefined,
            nextAuth,
          );
          void this.loadFromServer(nextWs.id, nextAuth);
        } else {
          this.serverBoards = [];
          this.publish(
            "ready",
            { boards: [], activeId: null },
            undefined,
            nextAuth,
          );
        }
      } else {
        this.publish(
          this.snapshot.status,
          this.snapshot.workspace,
          this.snapshot.errorMessage,
          { ...auth, workspaces: remaining },
        );
      }
    }
  };

  private guard = (event: BeforeUnloadEvent) => {
    if (this.pendingOps.length > 0 || this.flushing) {
      event.preventDefault();
      event.returnValue = true;
    }
  };

  connect = () => {
    window.addEventListener("beforeunload", this.guard);
    void this.restoreSession();
    return () => {
      window.removeEventListener("beforeunload", this.guard);
      this.disconnectRealtime();
    };
  };

  setEditing = () => {
    /* REST mode uses explicit board revisions; Phase 5 sockets will defer live updates. */
  };

  private buildAuthState(
    session: AuthSessionResponse,
    preferredWorkspaceId?: string | null,
  ): AuthState {
    const selectedId =
      preferredWorkspaceId &&
      session.workspaces.some((w) => w.id === preferredWorkspaceId)
        ? preferredWorkspaceId
        : (session.workspaces[0]?.id ?? null);
    const activeWorkspace = session.workspaces.find((w) => w.id === selectedId);
    return {
      status: "authenticated",
      user: session.user,
      workspaces: session.workspaces,
      activeWorkspaceId: selectedId,
      activeRole: activeWorkspace?.role ?? null,
    };
  }

  private async restoreSession(): Promise<boolean> {
    try {
      const session = await this.apiClient.me();
      const preferred = readSessionValue(workspaceSelectionKey);
      const auth = this.buildAuthState(session, preferred);
      if (!auth.activeWorkspaceId) {
        this.serverBoards = [];
        this.loaded = true;
        this.publish("ready", { boards: [], activeId: null }, undefined, auth);
        return true;
      }
      this.publish("loading", this.snapshot.workspace, undefined, auth);
      return await this.loadFromServer(auth.activeWorkspaceId, auth);
    } catch (error) {
      if (error instanceof ApiRequestError && error.statusCode === 401) {
        this.serverBoards = [];
        this.pendingOps = [];
        this.loaded = false;
        this.publish(
          "ready",
          { boards: [], activeId: null },
          undefined,
          unauthenticatedAuth,
        );
        return false;
      }
      const message =
        error instanceof Error
          ? error.message
          : "Could not reach the board API.";
      this.publish("failed", this.snapshot.workspace, message, checkingAuth);
      return false;
    }
  }

  login = async (input: LoginInput): Promise<void> => {
    const session = await this.apiClient.login(input);
    const auth = this.buildAuthState(session, null);
    this.pendingOps = [];
    this.idMap.clear();
    if (!auth.activeWorkspaceId) {
      this.serverBoards = [];
      this.loaded = true;
      this.publish("ready", { boards: [], activeId: null }, undefined, auth);
      return;
    }
    const loaded = await this.loadFromServer(auth.activeWorkspaceId, auth);
    if (!loaded && this.snapshot.auth?.status === "unauthenticated") {
      throw new Error(
        "Sign-in succeeded, but the browser did not retain the session cookie. Open the app using the same host as the API (for example http://127.0.0.1:3000 instead of http://localhost:3000).",
      );
    }
  };

  register = async (input: RegisterInput): Promise<void> => {
    const session = await this.apiClient.register(input);
    const auth = this.buildAuthState(session, null);
    this.pendingOps = [];
    this.idMap.clear();
    if (!auth.activeWorkspaceId) {
      this.serverBoards = [];
      this.loaded = true;
      this.publish("ready", { boards: [], activeId: null }, undefined, auth);
      return;
    }
    const loaded = await this.loadFromServer(auth.activeWorkspaceId, auth);
    if (!loaded && this.snapshot.auth?.status === "unauthenticated") {
      throw new Error(
        "Account created, but the browser did not retain the session cookie. Open the app using the same host as the API (for example http://127.0.0.1:3000 instead of http://localhost:3000).",
      );
    }
  };

  logout = async (): Promise<void> => {
    try {
      await this.apiClient.logout();
    } catch {
      /* Clear local state even if session already expired. */
    }
    this.serverBoards = [];
    this.pendingOps = [];
    this.idMap.clear();
    this.loaded = false;
    this.conflictServerBoard = null;
    this.publish(
      "ready",
      { boards: [], activeId: null },
      undefined,
      unauthenticatedAuth,
    );
  };

  selectWorkspace = async (workspaceId: string): Promise<void> => {
    const currentAuth = this.snapshot.auth;
    if (!currentAuth || currentAuth.status !== "authenticated") return;
    const target = currentAuth.workspaces.find((w) => w.id === workspaceId);
    if (!target) return;

    this.pendingOps = [];
    this.idMap.clear();
    this.conflictServerBoard = null;
    const nextAuth: AuthState = {
      ...currentAuth,
      activeWorkspaceId: target.id,
      activeRole: target.role,
    };
    this.publish(
      "loading",
      { boards: [], activeId: null },
      undefined,
      nextAuth,
    );
    await this.loadFromServer(target.id, nextAuth);
  };

  createWorkspace = async (name: string): Promise<WorkspaceSummaryDto> => {
    const created = await this.apiClient.createWorkspace({ name });
    const session = await this.apiClient.me();
    const nextAuth = this.buildAuthState(session, created.id);
    this.pendingOps = [];
    this.idMap.clear();
    this.publish("loading", { boards: [], activeId: null }, undefined, nextAuth);
    await this.loadFromServer(created.id, nextAuth);
    return created;
  };

  acceptInvitation = async (token: string): Promise<WorkspaceSummaryDto> => {
    const { workspace } = await this.apiClient.acceptInvitation({ token });
    const session = await this.apiClient.me();
    const nextAuth = this.buildAuthState(session, workspace.id);
    this.pendingOps = [];
    this.idMap.clear();
    this.publish("loading", { boards: [], activeId: null }, undefined, nextAuth);
    await this.loadFromServer(workspace.id, nextAuth);
    return workspace;
  };

  refreshWorkspaces = async (): Promise<void> => {
    const currentAuth = this.snapshot.auth;
    if (!currentAuth || currentAuth.status !== "authenticated") return;
    const session = await this.apiClient.me();
    const nextAuth = this.buildAuthState(session, currentAuth.activeWorkspaceId);
    if (nextAuth.activeWorkspaceId !== currentAuth.activeWorkspaceId) {
      if (nextAuth.activeWorkspaceId) {
        await this.loadFromServer(nextAuth.activeWorkspaceId, nextAuth);
      } else {
        this.serverBoards = [];
        this.publish("ready", { boards: [], activeId: null }, undefined, nextAuth);
      }
      return;
    }
    this.publish(
      this.snapshot.status,
      this.snapshot.workspace,
      this.snapshot.errorMessage,
      nextAuth,
    );
  };

  resolveId = (id: string): string => {
    let current = id;
    const seen = new Set<string>();
    while (this.idMap.has(current) && !seen.has(current)) {
      seen.add(current);
      current = this.idMap.get(current)!;
    }
    return current;
  };

  private findServerRevision(boardId: string): number {
    const resolved = this.resolveId(boardId);
    const board = this.serverBoards.find((b) => b.id === resolved);
    return board?.revision ?? 1;
  }

  private applyServerBoard(updated: Board, remapActiveFrom?: string) {
    const idx = this.serverBoards.findIndex((b) => b.id === updated.id);
    if (idx >= 0) {
      this.serverBoards = this.serverBoards.map((b, i) =>
        i === idx ? updated : b,
      );
    } else {
      this.serverBoards = [...this.serverBoards, updated];
    }

    if (this.pendingOps.length === 0) {
      const currentActive = this.snapshot.workspace.activeId;
      const mappedActive =
        remapActiveFrom && currentActive === remapActiveFrom
          ? updated.id
          : currentActive
            ? this.resolveId(currentActive)
            : null;
      const activeId = this.serverBoards.some((b) => b.id === mappedActive)
        ? mappedActive
        : (this.serverBoards[0]?.id ?? null);
      this.publish("ready", { boards: this.serverBoards, activeId });
    }
  }

  private async loadFromServer(
    workspaceId = this.snapshot.auth?.activeWorkspaceId ?? undefined,
    authOverride?: AuthState,
  ): Promise<boolean> {
    try {
      const response = await this.apiClient.listBoards(workspaceId);
      const boards = response.boards.map(dtoToBoard);
      this.serverBoards = boards;
      this.loaded = true;
      this.conflictServerBoard = null;
      this.idMap.clear();

      const baseAuth = authOverride ?? this.snapshot.auth ?? checkingAuth;
      const updatedAuth: AuthState =
        baseAuth.status === "authenticated"
          ? {
              ...baseAuth,
              activeWorkspaceId: response.workspace.id,
              activeRole: response.workspace.role ?? baseAuth.activeRole,
            }
          : baseAuth;

      const preferred =
        this.snapshot.status === "loading"
          ? readSessionValue(selectionKey)
          : this.snapshot.workspace.activeId;
      const activeId = boards.some((b) => b.id === preferred)
        ? preferred
        : (boards[0]?.id ?? null);

      this.publish("ready", { boards, activeId }, undefined, updatedAuth);
      return true;
    } catch (error) {
      if (error instanceof ApiRequestError && error.statusCode === 401) {
        this.serverBoards = [];
        this.pendingOps = [];
        this.publish(
          "ready",
          { boards: [], activeId: null },
          undefined,
          unauthenticatedAuth,
        );
        return false;
      }
      const message =
        error instanceof Error
          ? error.message
          : "Could not reach the board API.";
      this.publish(
        "failed",
        this.snapshot.workspace,
        message,
        authOverride ?? this.snapshot.auth,
      );
      return false;
    }
  }

  private resolveActionIds(action: Action): Action {
    switch (action.type) {
      case "select":
      case "deleteBoard":
      case "deleteTask":
        return { ...action, id: this.resolveId(action.id) };
      case "saveBoard":
        return {
          ...action,
          board: {
            ...action.board,
            id: this.resolveId(action.board.id),
            columns: action.board.columns.map((c) => ({
              ...c,
              id: this.resolveId(c.id),
            })),
          },
        };
      case "saveTask":
        return {
          ...action,
          to: this.resolveId(action.to),
          task: {
            ...action.task,
            id: this.resolveId(action.task.id),
            subtasks: action.task.subtasks.map((s) => ({
              ...s,
              id: this.resolveId(s.id),
            })),
          },
        };
      case "move":
        return {
          ...action,
          id: this.resolveId(action.id),
          to: this.resolveId(action.to),
        };
      case "toggle":
        return {
          ...action,
          id: this.resolveId(action.id),
          subtaskId: this.resolveId(action.subtaskId),
        };
      default:
        return action satisfies never;
    }
  }

  dispatch = (rawAction: Action) => {
    const action = this.resolveActionIds(rawAction);
    const current = this.snapshot.workspace;

    if (
      action.type !== "select" &&
      this.snapshot.auth?.activeRole === "viewer"
    ) {
      this.publish(
        "failed",
        current,
        "Viewers have read-only access to this workspace.",
      );
      return;
    }

    const next = reducer(current, action);
    if (next === current) return;

    if (action.type === "select") {
      this.publish(this.snapshot.status, next, this.snapshot.errorMessage);
      return;
    }

    const op = this.buildQueuedOp(current, next, action);
    if (!op) {
      this.publish(this.snapshot.status, next, this.snapshot.errorMessage);
      return;
    }

    this.pendingOps.push(op);

    if (
      this.snapshot.status === "conflict" ||
      this.snapshot.status === "failed"
    ) {
      this.publish(this.snapshot.status, next, this.snapshot.errorMessage);
      return;
    }

    this.publish("saving", next);
    void this.flushQueue();
  };

  private buildQueuedOp(
    before: Workspace,
    after: Workspace,
    action: Action,
  ): QueuedOp | null {
    const activeBefore = before.boards.find((b) => b.id === before.activeId);
    const activeAfter = after.boards.find((b) => b.id === after.activeId);
    const workspaceId = this.snapshot.auth?.activeWorkspaceId;

    switch (action.type) {
      case "select":
        return null;
      case "saveBoard": {
        const exists = before.boards.some((b) => b.id === action.board.id);
        if (exists) {
          return {
            kind: "updateBoard",
            boardId: action.board.id,
            draft: action.board,
          };
        }
        if (!workspaceId) return null;
        return {
          kind: "createBoard",
          workspaceId,
          tempBoardId: action.board.id,
          draft: action.board,
        };
      }
      case "deleteBoard":
        return { kind: "deleteBoard", boardId: action.id };
      case "saveTask": {
        if (!activeBefore) return null;
        const existing = locate(activeBefore, action.task.id);
        if (!existing) {
          return {
            kind: "createTask",
            boardId: activeBefore.id,
            columnId: action.to,
            tempTaskId: action.task.id,
            task: action.task,
          };
        }
        return {
          kind: "updateTask",
          boardId: activeBefore.id,
          task: action.task,
          columnId: action.to,
        };
      }
      case "move": {
        if (!activeAfter) return null;
        const destCol = activeAfter.columns.find((c) => c.id === action.to);
        if (!destCol) return null;
        const idx = destCol.tasks.findIndex((t) => t.id === action.id);
        if (idx === -1) return null;
        const beforeTaskId = destCol.tasks[idx + 1]?.id ?? null;
        return {
          kind: "moveTask",
          boardId: activeAfter.id,
          taskId: action.id,
          targetColumnId: action.to,
          beforeTaskId,
        };
      }
      case "deleteTask":
        if (!activeBefore) return null;
        return {
          kind: "deleteTask",
          boardId: activeBefore.id,
          taskId: action.id,
        };
      case "toggle": {
        if (!activeAfter) return null;
        const found = locate(activeAfter, action.id);
        const sub = found?.task.subtasks.find((s) => s.id === action.subtaskId);
        if (!found || !sub) return null;
        return {
          kind: "toggleSubtask",
          boardId: activeAfter.id,
          taskId: action.id,
          subtaskId: action.subtaskId,
          isCompleted: sub.isCompleted,
        };
      }
      default:
        return action satisfies never;
    }
  }

  private async flushQueue(): Promise<void> {
    if (this.flushing) return;
    this.flushing = true;

    try {
      while (this.pendingOps.length > 0) {
        const op = this.pendingOps[0];
        await this.executeOp(op);
        this.pendingOps.shift();
      }

      const currentActive = this.snapshot.workspace.activeId;
      const mappedActive = currentActive ? this.resolveId(currentActive) : null;
      const activeId = this.serverBoards.some((b) => b.id === mappedActive)
        ? mappedActive
        : (this.serverBoards[0]?.id ?? null);
      this.publish("ready", { boards: this.serverBoards, activeId });
    } catch (error) {
      if (error instanceof ApiRequestError && error.statusCode === 401) {
        this.pendingOps = [];
        this.serverBoards = [];
        this.publish(
          "ready",
          { boards: [], activeId: null },
          undefined,
          unauthenticatedAuth,
        );
      } else if (error instanceof ApiConflictError) {
        this.conflictServerBoard = dtoToBoard(error.board);
        this.publish("conflict", this.snapshot.workspace, error.message);
      } else {
        const message =
          error instanceof ApiRequestError || error instanceof Error
            ? error.message
            : "Saving to the server failed.";
        this.publish("failed", this.snapshot.workspace, message);
      }
    } finally {
      this.flushing = false;
    }
  }

  private preserveTaskFocus(tempTaskId: string, serverTaskId: string) {
    if (typeof document === "undefined") return;
    const tempElementId = "task-" + tempTaskId;
    if (document.activeElement?.id !== tempElementId) return;
    requestAnimationFrame(() => {
      document
        .getElementById("task-" + serverTaskId)
        ?.focus({ preventScroll: true });
    });
  }

  private async executeOp(op: QueuedOp): Promise<void> {
    switch (op.kind) {
      case "createBoard": {
        const createdDto = await this.apiClient.createBoard({
          workspaceId: op.workspaceId,
          name: op.draft.name,
          ...(op.draft.keyPrefix ? { keyPrefix: op.draft.keyPrefix } : {}),
          columns: op.draft.columns.map((c) => ({ name: c.name })),
        });
        const created = dtoToBoard(createdDto);
        this.idMap.set(op.tempBoardId, created.id);
        op.draft.columns.forEach((col, i) => {
          const serverCol = created.columns[i];
          if (serverCol) this.idMap.set(col.id, serverCol.id);
        });
        this.applyServerBoard(created, op.tempBoardId);
        return;
      }
      case "updateBoard": {
        const boardId = this.resolveId(op.boardId);
        const revision = this.findServerRevision(boardId);
        const serverBoard = this.serverBoards.find((b) => b.id === boardId);
        const existingColIds = new Set(
          serverBoard?.columns.map((c) => c.id) ?? [],
        );
        const updatedDto = await this.apiClient.updateBoard(boardId, {
          name: op.draft.name,
          expectedBoardRevision: revision,
          columns: op.draft.columns.map((c) => {
            const resolvedColId = this.resolveId(c.id);
            return existingColIds.has(resolvedColId)
              ? { id: resolvedColId, name: c.name }
              : { name: c.name };
          }),
        });
        const updated = dtoToBoard(updatedDto);
        op.draft.columns.forEach((col, i) => {
          const serverCol = updated.columns[i];
          if (serverCol) this.idMap.set(col.id, serverCol.id);
        });
        this.applyServerBoard(updated);
        return;
      }
      case "deleteBoard": {
        const boardId = this.resolveId(op.boardId);
        await this.apiClient.deleteBoard(boardId);
        this.serverBoards = this.serverBoards.filter((b) => b.id !== boardId);
        return;
      }
      case "createTask": {
        const boardId = this.resolveId(op.boardId);
        const columnId = this.resolveId(op.columnId);
        const revision = this.findServerRevision(boardId);
        const { createdTaskId, board: boardDto } =
          await this.apiClient.createTask(boardId, {
            columnId,
            title: op.task.title,
            description: op.task.description,
            subtasks: op.task.subtasks.map((s) => ({
              title: s.title,
              isCompleted: s.isCompleted,
            })),
            expectedBoardRevision: revision,
          });
        const updated = dtoToBoard(boardDto);
        this.idMap.set(op.tempTaskId, createdTaskId);
        const createdTask = locate(updated, createdTaskId)?.task;
        if (createdTask) {
          op.task.subtasks.forEach((sub, idx) => {
            const serverSub = createdTask.subtasks[idx];
            if (serverSub) this.idMap.set(sub.id, serverSub.id);
          });
        }
        this.preserveTaskFocus(op.tempTaskId, createdTaskId);
        this.applyServerBoard(updated);
        return;
      }
      case "updateTask": {
        const boardId = this.resolveId(op.boardId);
        const taskId = this.resolveId(op.task.id);
        const columnId = this.resolveId(op.columnId);
        const revision = this.findServerRevision(boardId);
        const serverBoard = this.serverBoards.find((b) => b.id === boardId);
        const existingSubIds = new Set(
          (serverBoard ? locate(serverBoard, taskId)?.task.subtasks : [])?.map(
            (s) => s.id,
          ) ?? [],
        );
        const updatedDto = await this.apiClient.updateTask(taskId, {
          title: op.task.title,
          description: op.task.description,
          columnId,
          expectedBoardRevision: revision,
          subtasks: op.task.subtasks.map((s) => {
            const resolvedSubId = this.resolveId(s.id);
            return existingSubIds.has(resolvedSubId)
              ? {
                  id: resolvedSubId,
                  title: s.title,
                  isCompleted: s.isCompleted,
                }
              : { title: s.title, isCompleted: s.isCompleted };
          }),
        });
        const updated = dtoToBoard(updatedDto);
        const updatedTask = locate(updated, taskId)?.task;
        if (updatedTask) {
          op.task.subtasks.forEach((sub, idx) => {
            const serverSub = updatedTask.subtasks[idx];
            if (serverSub) this.idMap.set(sub.id, serverSub.id);
          });
        }
        this.applyServerBoard(updated);
        return;
      }
      case "moveTask": {
        const boardId = this.resolveId(op.boardId);
        const taskId = this.resolveId(op.taskId);
        const targetColumnId = this.resolveId(op.targetColumnId);
        const beforeTaskId =
          op.beforeTaskId !== null ? this.resolveId(op.beforeTaskId) : null;
        const revision = this.findServerRevision(boardId);
        const updatedDto = await this.apiClient.moveTask(taskId, {
          targetColumnId,
          beforeTaskId,
          expectedBoardRevision: revision,
        });
        this.applyServerBoard(dtoToBoard(updatedDto));
        return;
      }
      case "deleteTask": {
        const boardId = this.resolveId(op.boardId);
        const taskId = this.resolveId(op.taskId);
        const revision = this.findServerRevision(boardId);
        const updatedDto = await this.apiClient.deleteTask(taskId, revision);
        this.applyServerBoard(dtoToBoard(updatedDto));
        return;
      }
      case "toggleSubtask": {
        const boardId = this.resolveId(op.boardId);
        const taskId = this.resolveId(op.taskId);
        const subtaskId = this.resolveId(op.subtaskId);
        const revision = this.findServerRevision(boardId);
        const updatedDto = await this.apiClient.toggleSubtask(
          taskId,
          subtaskId,
          {
            isCompleted: op.isCompleted,
            expectedBoardRevision: revision,
          },
        );
        this.applyServerBoard(dtoToBoard(updatedDto));
        return;
      }
    }
  }

  importBoards = async (
    boards: Board[],
    options?: { idempotencyKey?: string },
  ): Promise<ImportBoardsResult> => {
    if (this.snapshot.status !== "ready" || boards.length === 0) {
      return {
        ok: false,
        message: "Resolve the current storage warning before importing.",
      };
    }

    try {
      this.publish("saving", this.snapshot.workspace);
      const idempotencyKey = options?.idempotencyKey ?? crypto.randomUUID();
      const response = await this.apiClient.importBoards({
        workspaceId: this.snapshot.auth?.activeWorkspaceId ?? undefined,
        idempotencyKey,
        boards: boards.map((board) => ({
          name: board.name,
          ...(board.keyPrefix && isValidKeyPrefix(board.keyPrefix)
            ? { keyPrefix: normalizeKeyPrefix(board.keyPrefix) }
            : {}),
          columns: board.columns.map((column) => ({
            name: column.name,
            category: column.category,
            tasks: column.tasks.map((task) => ({
              title: task.title,
              description: task.description,
              subtasks: task.subtasks.map((sub) => ({
                title: sub.title,
                isCompleted: sub.isCompleted,
              })),
            })),
          })),
        })),
      });

      const imported = response.boards.map(dtoToBoard);
      const byId = new Map(this.serverBoards.map((b) => [b.id, b]));
      for (const board of imported) {
        byId.set(board.id, board);
      }
      this.serverBoards = Array.from(byId.values());
      const activeId =
        imported[0]?.id ?? this.snapshot.workspace.activeId ?? null;
      this.publish("ready", { boards: this.serverBoards, activeId });

      return {
        ok: true,
        duplicate: response.duplicate,
        message: response.duplicate
          ? "These boards were already imported earlier. No duplicate copies were created."
          : `Imported ${imported.length} board(s) to the server.`,
      };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Board import failed.";
      this.publish("ready", this.snapshot.workspace);
      return { ok: false, message };
    }
  };

  recover = async (): Promise<boolean> => {
    if (this.snapshot.status !== "conflict") return false;
    try {
      const previousById = new Map(this.serverBoards.map((b) => [b.id, b]));
      const changedBoards = this.snapshot.workspace.boards.filter((board) => {
        const resolvedId = this.resolveId(board.id);
        const prev = previousById.get(resolvedId);
        return !prev || JSON.stringify(prev) !== JSON.stringify(board);
      });

      if (changedBoards.length > 0) {
        await this.apiClient.importBoards({
          workspaceId: this.snapshot.auth?.activeWorkspaceId ?? undefined,
          idempotencyKey: `conflict-copy-${crypto.randomUUID()}`,
          boards: changedBoards.map((board) => ({
            name: board.name,
            columns: board.columns.map((column) => ({
              name: column.name,
              category: column.category,
              tasks: column.tasks.map((task) => ({
                title: task.title,
                description: task.description,
                subtasks: task.subtasks.map((sub) => ({
                  title: sub.title,
                  isCompleted: sub.isCompleted,
                })),
              })),
            })),
          })),
        });
      }

      this.pendingOps = [];
      this.conflictServerBoard = null;
      return await this.loadFromServer();
    } catch {
      return false;
    }
  };

  discard = () => {
    if (
      this.snapshot.status !== "conflict" &&
      this.snapshot.status !== "failed"
    ) {
      return;
    }
    this.pendingOps = [];
    if (this.conflictServerBoard) {
      const updated = this.conflictServerBoard;
      this.conflictServerBoard = null;
      this.applyServerBoard(updated);
    }
    void this.loadFromServer();
  };

  retry = () => {
    if (this.snapshot.status !== "failed") return;
    if (this.snapshot.auth?.status === "checking") {
      this.publish("loading");
      void this.restoreSession();
      return;
    }
    if (!this.loaded) {
      this.publish("loading");
      void this.loadFromServer();
      return;
    }
    if (this.pendingOps.length === 0) {
      this.publish("ready", {
        boards: this.serverBoards,
        activeId: this.snapshot.workspace.activeId,
      });
      return;
    }
    this.publish("saving", this.snapshot.workspace);
    void this.flushQueue();
  };

  syncBoardFromServer = (
    boardDto: BoardDto,
    options?: { select?: boolean },
  ) => {
    const updated = dtoToBoard(boardDto);
    const exists = this.serverBoards.some((b) => b.id === updated.id);
    this.serverBoards = exists
      ? this.serverBoards.map((b) => (b.id === updated.id ? updated : b))
      : [...this.serverBoards, updated];

    const activeId = options?.select
      ? updated.id
      : (this.snapshot.workspace.activeId ?? updated.id);
    this.publish("ready", { boards: this.serverBoards, activeId });
  };
}
