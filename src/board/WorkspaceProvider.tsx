"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { BackupDownload } from "./BackupDownload";
import { WorkspaceStore } from "./storage";

const WorkspaceContext = createContext<WorkspaceStore | null>(null);
export function useWorkspaceActions() {
  const store = useContext(WorkspaceContext);
  if (!store) throw new Error("WorkspaceProvider is missing");
  return store;
}
export function useWorkspace() {
  const store = useWorkspaceActions();
  const workspace = useSyncExternalStore(
    store.subscribe,
    store.getWorkspace,
    store.getServerWorkspace,
  );
  const { boards, activeId } = workspace;
  return {
    boards,
    board: boards.find((b) => b.id === activeId),
    dispatch: store.dispatch,
    setEditing: store.setEditing,
  };
}

const warnings = {
  conflict:
    "Another tab saved changes. Your edits are only in this tab. Keep changed boards as copies or download them before discarding. Deletions will not be replayed.",
  failed:
    "Browser storage is unavailable or full. Changes are only in this tab.",
  invalid:
    "Saved browser storage is invalid. The original data is untouched. Changes are only in this tab.",
};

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

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [store] = useState(() => new WorkspaceStore());
  const { status, workspace } = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot,
  );
  useEffect(() => store.connect(), [store]);
  return (
    <WorkspaceContext.Provider value={store}>
      <div className="kanban">
        {(status === "failed" ||
          status === "conflict" ||
          status === "invalid") && (
          <aside className="warning" aria-label="Storage issue">
            <p role="alert">{warnings[status]}</p>
            <BackupDownload workspace={workspace} label="Download copy" />
            {status === "failed" && (
              <button onClick={store.retry}>Retry saving</button>
            )}
            {status !== "failed" && <Recovery key={status} status={status} />}
            {status === "conflict" && (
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
        <div className="workspace" inert={status === "loading"}>
          {children}
        </div>
      </div>
    </WorkspaceContext.Provider>
  );
}
