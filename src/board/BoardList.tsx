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
    <nav
      aria-label="Project boards"
      className="sidebar max-h-[36vh] flex-none overflow-y-auto border-0 border-b border-solid border-line bg-sidebar px-3.5 py-4 md:max-h-none md:basis-sidebar md:border-r md:border-b-0 md:py-9"
    >
      {auth?.status === "authenticated" && (
        <div className="mb-5 flex flex-col gap-2.5 rounded-panel border border-solid border-line bg-surface p-3">
          <label>
            Workspace
            <select
              className="mt-1 rounded-md border-line px-2.5 py-[7px] text-[14px]"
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
          <p className="text-[0.82rem] text-muted">
            {auth.user?.name} ·{" "}
            <span className="font-semibold text-ink capitalize">
              {auth.activeRole}
            </span>
          </p>
          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              className="account-action"
              onClick={() => open({ type: "workspace-access" })}
            >
              Workspace & access
            </button>
            <button
              type="button"
              className="account-action"
              onClick={() => void store.logout?.()}
            >
              Sign out
            </button>
          </div>
        </div>
      )}
      <h2 className="mx-2.5 mb-4.5 font-mono text-[12px] leading-[normal] font-bold tracking-[1.4px] text-muted uppercase">
        All boards ({boards.length})
      </h2>
      {boards.map((b, index) => (
        <button
          key={b.id}
          className="board-link group aria-[current=page]:bg-selected aria-[current=page]:text-selected-ink"
          ref={board === b ? active : undefined}
          aria-current={board === b ? "page" : undefined}
          onClick={() => dispatch({ type: "select", id: b.id })}
        >
          <span
            aria-hidden="true"
            className="font-mono text-[13px] leading-[normal] font-normal text-muted group-aria-[current=page]:text-inherit"
          >
            {String(index + 1).padStart(2, "0")}
          </span>
          <span>{b.name}</span>
        </button>
      ))}

      {canWrite && (
        <div className="mt-2.5 flex flex-col gap-0.5">
          <button
            className="board-link create text-accent"
            onClick={() => open({ type: "create-board" })}
          >
            + New board
          </button>
          {auth?.status === "authenticated" && (
            <button
              className="board-link create text-accent"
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
