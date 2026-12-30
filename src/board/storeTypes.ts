import type { Action, Board, Workspace } from "./model";

export type StoreMode = "local" | "api";

export type StoreStatus =
  | "loading"
  | "ready"
  | "saving"
  | "conflict"
  | "failed"
  | "invalid";

export type StoreSnapshot = {
  workspace: Workspace;
  status: StoreStatus;
  errorMessage?: string;
};

export type ImportBoardsResult = {
  ok: boolean;
  duplicate?: boolean;
  message?: string;
};

export interface BoardStore {
  readonly mode: StoreMode;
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
}
