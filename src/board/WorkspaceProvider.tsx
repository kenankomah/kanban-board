"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { ApiWorkspaceStore } from "./apiStorage";
import { AuthScreen } from "./AuthScreen";
import { BackupDownload } from "./BackupDownload";
import { WorkspaceStore } from "./storage";
import type { BoardStore, StoreMode } from "./storeTypes";

const WorkspaceContext = createContext<BoardStore | null>(null);

export function useWorkspaceActions() {
  const store = useContext(WorkspaceContext);
  if (!store) throw new Error("WorkspaceProvider is missing");
  return store;
}

export function useWorkspace() {
  const store = useWorkspaceActions();
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );
  const { boards, activeId } = snapshot.workspace;
  const auth = snapshot.auth;
  const canWrite = !auth || auth.activeRole !== "viewer";
  const canDeleteBoard = !auth || auth.activeRole === "owner";
  return {
    boards,
    board: boards.find((b) => b.id === activeId),
    dispatch: store.dispatch,
    setEditing: store.setEditing,
    auth,
    realtimeStatus: snapshot.realtimeStatus,
    canWrite,
    canDeleteBoard,
  };
}

const localWarnings = {
  conflict:
    "Another tab saved changes. Your edits are only in this tab. Keep changed boards as copies or download them before discarding. Deletions will not be replayed.",
  failed:
    "Browser storage is unavailable or full. Changes are only in this tab.",
  invalid:
    "Saved browser storage is invalid. The original data is untouched. Changes are only in this tab.",
};

const apiWarnings = {
  conflict:
    "This board changed in another session. Your latest edit was not saved. Keep changed boards as copies, download a backup, or reload the latest server version.",
  failed:
    "Could not save changes to the server. Changes are only in this tab until retried or reloaded.",
  invalid: localWarnings.invalid,
};

function createStore(apiUrl?: string): BoardStore {
  const resolved = apiUrl?.trim() || process.env.NEXT_PUBLIC_API_URL?.trim();
  return resolved ? new ApiWorkspaceStore(resolved) : new WorkspaceStore();
}

function warningCopy(
  mode: StoreMode,
  status: "conflict" | "failed" | "invalid",
  errorMessage?: string,
) {
  const base = mode === "api" ? apiWarnings[status] : localWarnings[status];
  if (mode === "api" && errorMessage) {
    return `${base} (${errorMessage})`;
  }
  return base;
}

function Recovery({ status }: { status: "invalid" | "conflict" }) {
  const store = useWorkspaceActions();
  const [recoveryError, setRecoveryError] = useState(false);
  return (
    <>
      <button
        onClick={async () => {
          const repair = status === "invalid";
          if (
            repair &&
            !window.confirm(
              "Archive the unreadable data and save the currently displayed boards?",
            )
          )
            return;
          setRecoveryError(!(await store.recover()));
        }}
      >
        {status === "conflict"
          ? "Keep changed boards as copies"
          : "Archive and repair"}
      </button>
      {recoveryError && (
        <p role="alert">
          Recovery failed. Download your changes and check available storage
          before retrying.
        </p>
      )}
    </>
  );
}

export function WorkspaceProvider({
  children,
  apiUrl,
}: {
  children: ReactNode;
  apiUrl?: string;
}) {
  const [store] = useState<BoardStore>(() => createStore(apiUrl));
  const { status, workspace, errorMessage, auth } = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );
  useEffect(() => store.connect(), [store]);

  const needsAuth = store.mode === "api" && auth?.status === "unauthenticated";

  return (
    <WorkspaceContext.Provider value={store}>
      <div className="kanban">
        {(status === "failed" ||
          status === "conflict" ||
          status === "invalid") && (
          <aside
            className="warning flex max-h-[40dvh] w-full flex-wrap items-center gap-2 overflow-auto bg-notice px-4 py-2 text-notice-ink"
            aria-label="Storage issue"
          >
            <p className="flex-[1_1_300px]" role="alert">
              {warningCopy(store.mode, status, errorMessage)}
            </p>
            <BackupDownload workspace={workspace} label="Download copy" />
            {status === "failed" && (
              <button onClick={store.retry}>Retry saving</button>
            )}
            {status !== "failed" && <Recovery key={status} status={status} />}
            {(status === "conflict" ||
              (store.mode === "api" && status === "failed")) && (
              <button
                onClick={() => {
                  if (
                    window.confirm(
                      "Discard local edits and reload the latest saved boards?",
                    )
                  )
                    store.discard();
                }}
              >
                Discard local edits and reload
              </button>
            )}
          </aside>
        )}
        {needsAuth ? (
          <AuthScreen />
        ) : (
          <div className="workspace" inert={status === "loading"}>
            {children}
          </div>
        )}
      </div>
    </WorkspaceContext.Provider>
  );
}
