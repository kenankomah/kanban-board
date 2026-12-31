import { useLayoutEffect, useRef } from "react";
import { useWorkspace, useWorkspaceActions } from "./WorkspaceProvider";
import type { Open } from "./useBoardDialog";

export function BoardList({ open }: { open: Open }) {
  const { board, boards, dispatch, auth, canWrite } = useWorkspace();
  const store = useWorkspaceActions();
  const active = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    active.current?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [board?.id]);

  return (
    <nav aria-label="Project boards" className="board-list sidebar">
      {auth?.status === "authenticated" && (
        <div className="workspace-switcher">
          <label>
            Workspace
            <select
              aria-label="Active workspace"
              value={auth.activeWorkspaceId ?? ""}
              onChange={(e) => void store.selectWorkspace?.(e.target.value)}
            >
              {auth.workspaces.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.name} ({ws.role})
                </option>
              ))}
            </select>
          </label>
          <p className="account-meta">
            {auth.user?.name} · <span>{auth.activeRole}</span>
          </p>
          <div className="workspace-switcher-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => open({ type: "workspace-access" })}
            >
              Workspace & access
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => void store.logout?.()}
            >
              Sign out
            </button>
          </div>
        </div>
      )}
      <h2>All boards ({boards.length})</h2>
      {boards.map((b, index) => (
        <button
          key={b.id}
          ref={board === b ? active : undefined}
          aria-current={board === b ? "page" : undefined}
          onClick={() => dispatch({ type: "select", id: b.id })}
        >
          <span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
          <span>{b.name}</span>
        </button>
      ))}

      {canWrite && (
        <div className="sidebar-create-actions">
          <button
            className="create"
            onClick={() => open({ type: "create-board" })}
          >
            + New board
          </button>
          {auth?.status === "authenticated" && (
            <button
              className="create"
              onClick={() => open({ type: "create-from-brief" })}
            >
              + From brief
            </button>
          )}
        </div>
      )}
    </nav>
  );
}
