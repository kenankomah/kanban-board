import {
  initialWorkspace,
  reducer,
  type Board,
  type Workspace,
  type Action,
} from "./model";

import { appendCopies, formatVersion, parseWorkspace } from "./backup";
import type {
  BoardStore,
  ImportBoardsResult,
  StoreSnapshot,
  StoreStatus,
} from "./storeTypes";

export const workspaceStorageKey = "kanban.workspace.v1";
const key = workspaceStorageKey;
const selectionKey = "kanban.selectedBoard";
const initial: StoreSnapshot = { workspace: initialWorkspace, status: "loading" };

function readWorkspace(raw: string | null): Workspace {
  if (raw === null) return { ...initialWorkspace };
  return parseWorkspace(raw);
}

function selectedBoard() {
  try {
    return sessionStorage.getItem(selectionKey);
  } catch {
    return null;
  }
}

function archiveOnce(raw: string) {
  // A previous repair may have saved the archive but failed to replace the workspace.
  const prefix = key + ".recovery.";
  const archived = Object.keys(localStorage).some(
    (id) => id.startsWith(prefix) && localStorage.getItem(id) === raw,
  );
  if (!archived) localStorage.setItem(prefix + crypto.randomUUID(), raw);
}

// Each provider owns one store. Keep the exact last read to detect legacy writers too.
export class WorkspaceStore implements BoardStore {
  readonly mode = "local" as const;
  private snapshot = initial;
  private listeners = new Set<() => void>();
  private baseline: string | null = null;
  private savedBoards = initialWorkspace.boards;
  private editing = false;
  private deferred = false;
  private dirty = false;
  getWorkspace = () => this.snapshot.workspace;
  getServerWorkspace = () => initial.workspace;
  getSnapshot = () => this.snapshot;
  getServerSnapshot = () => initial;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private publish(status: StoreStatus, workspace = this.snapshot.workspace) {
    if (status === "ready") this.savedBoards = workspace.boards;
    if (workspace.activeId !== this.snapshot.workspace.activeId) {
      try {
        sessionStorage.setItem(selectionKey, workspace.activeId ?? "");
      } catch {
        /* Selection is optional. */
      }
    }
    this.snapshot = { workspace, status };
    this.listeners.forEach((listener) => listener());
  }
  private refresh = () => {
    const { status, workspace } = this.snapshot;
    if (status !== "ready" && status !== "loading" && status !== "invalid")
      return;
    if (this.editing) {
      this.deferred = true;
      return;
    }
    this.deferred = false;
    let raw: string | null;
    try {
      raw = localStorage.getItem(key);
    } catch {
      if (status !== "invalid") this.publish("failed");
      return;
    }
    if (status !== "loading" && raw === this.baseline) return;
    try {
      const next = readWorkspace(raw);
      // Another tab repaired the save while this tab had local edits.
      if (status === "invalid" && this.dirty) {
        this.publish("conflict");
        return;
      }
      const preferred =
        status === "loading" ? selectedBoard() : workspace.activeId;
      if (next.boards.some((b) => b.id === preferred))
        next.activeId = preferred;
      this.baseline = raw;
      this.publish("ready", next);
    } catch {
      this.baseline = raw;
      this.publish("invalid");
    }
  };
  private onStorage = (event: StorageEvent) => {
    if (event.key === key || event.key === null) this.refresh();
  };
  private guard = (event: BeforeUnloadEvent) => {
    if (this.dirty) {
      event.preventDefault();
      event.returnValue = true;
    }
  };
  connect = () => {
    window.addEventListener("storage", this.onStorage);
    window.addEventListener("pageshow", this.refresh);
    window.addEventListener("beforeunload", this.guard);
    this.refresh();
    return () => {
      window.removeEventListener("storage", this.onStorage);
      window.removeEventListener("pageshow", this.refresh);
      window.removeEventListener("beforeunload", this.guard);
    };
  };
  setEditing = (editing: boolean) => {
    this.editing = editing;
    if (!editing && this.deferred) this.refresh();
  };
  dispatch = (action: Action) => {
    const { workspace } = this.snapshot;
    const next = reducer(workspace, action);
    if (next === workspace) return;
    this.apply(next);
  };
  private apply(next: Workspace) {
    const { workspace, status } = this.snapshot;
    const boardsChanged = next.boards !== workspace.boards;
    if (boardsChanged) this.dirty = true;
    if (!boardsChanged || status !== "ready") {
      this.publish(status, next);
      return;
    }
    this.publish("saving", next);
    void this.persist();
  }
  importBoards = async (boards: Board[]): Promise<ImportBoardsResult> => {
    if (this.snapshot.status !== "ready") {
      return {
        ok: false,
        message: "Resolve the storage warning before importing.",
      };
    }
    this.apply(appendCopies(this.snapshot.workspace, boards));
    return { ok: true, duplicate: false };
  };
  recover = async (): Promise<boolean> => {
    const { status } = this.snapshot;
    if (status !== "conflict" && status !== "invalid") return false;
    try {
      return await navigator.locks.request(key, () => {
        const raw = localStorage.getItem(key);
        // A storage event can resolve the warning while waiting for the lock.
        if (this.snapshot.status !== status) return true;
        let next = this.snapshot.workspace;
        if (status === "conflict") {
          // Preserve the latest disk contents, including other tabs' additions.
          const previous = new Map(this.savedBoards.map((b) => [b.id, b]));
          const changed = next.boards.filter((board) => {
            const old = previous.get(board.id);
            return (
              old !== board && JSON.stringify(old) !== JSON.stringify(board)
            );
          });
          next = appendCopies(readWorkspace(raw), changed);
        } else {
          if (raw !== this.baseline) {
            this.refresh();
            return this.snapshot.status !== "invalid";
          }
          if (raw === null) return false;
          archiveOnce(raw);
        }
        this.commit(next);
        return true;
      });
    } catch {
      return false;
    }
  };
  discard = () => {
    if (this.snapshot.status === "conflict") {
      this.dirty = false;
      window.location.reload();
    }
  };
  retry = () => {
    if (this.snapshot.status !== "failed") return;
    if (!this.dirty) {
      this.publish("loading");
      this.refresh();
      return;
    }
    this.publish("saving");
    void this.persist();
  };
  private async persist() {
    try {
      // The lock covers the comparison AND the write. Rapid edits while waiting
      // are folded into the snapshot read inside the lock.
      await navigator.locks.request(key, () => {
        if (localStorage.getItem(key) !== this.baseline) {
          this.publish("conflict");
          return;
        }
        this.commit(this.snapshot.workspace);
      });
    } catch {
      this.publish("failed");
    }
  }

  // Called only inside the exclusive lock.
  private commit(workspace: Workspace) {
    const serialized = JSON.stringify({
      version: formatVersion,
      revision: crypto.randomUUID(),
      boards: workspace.boards,
    });
    localStorage.setItem(key, serialized);
    this.baseline = serialized;
    this.dirty = false;
    this.deferred = false;
    this.publish("ready", workspace);
  }
}
