import type {
  BoardDto,
  LoginInput,
  RealtimeBoardEventDto,
  RegisterInput,
  UserDto,
  WorkspaceRoleDto,
  WorkspaceSummaryDto,
} from "../../shared/contracts";
import type { KanbanApiClient } from "./apiClient";
import type { Action, Board, Workspace } from "./model";

export type StoreMode = "local" | "api";

export type StoreStatus =
  | "loading"
  | "ready"
  | "saving"
  | "conflict"
  | "failed"
  | "invalid";

export type RealtimeStatus = "disconnected" | "connecting" | "connected";

export type AuthState = {
  status: "checking" | "authenticated" | "unauthenticated";
  user: UserDto | null;
  workspaces: WorkspaceSummaryDto[];
  activeWorkspaceId: string | null;
  activeRole: WorkspaceRoleDto | null;
};

export type StoreSnapshot = {
  workspace: Workspace;
  status: StoreStatus;
  errorMessage?: string;
  auth?: AuthState;
  realtimeStatus?: RealtimeStatus;
};

export type ImportBoardsResult = {
  ok: boolean;
  duplicate?: boolean;
  message?: string;
};

export interface BoardStore {
  readonly mode: StoreMode;
  readonly apiClient?: KanbanApiClient;
  getWorkspace: () => Workspace;
  getServerWorkspace: () => Workspace;
  getSnapshot: () => StoreSnapshot;
  getServerSnapshot: () => StoreSnapshot;
  subscribe: (listener: () => void) => () => void;
  connect: () => () => void;
  setEditing: (editing: boolean) => void;
  dispatch: (action: Action) => void;
  importBoards: (
    boards: Board[],
    options?: { idempotencyKey?: string },
  ) => Promise<ImportBoardsResult>;
  recover: () => Promise<boolean>;
  discard: () => void;
  retry: () => void;
  login?: (input: LoginInput) => Promise<void>;
  register?: (input: RegisterInput) => Promise<void>;
  logout?: () => Promise<void>;
  selectWorkspace?: (workspaceId: string) => Promise<void>;
  createWorkspace?: (name: string) => Promise<WorkspaceSummaryDto>;
  acceptInvitation?: (token: string) => Promise<WorkspaceSummaryDto>;
  refreshWorkspaces?: () => Promise<void>;
  syncBoardFromServer?: (
    board: BoardDto,
    options?: { select?: boolean },
  ) => void;
  subscribeRealtimeEvents?: (
    listener: (event: RealtimeBoardEventDto) => void,
  ) => () => void;
  resolveId?: (id: string) => string;
}
