import { useRef } from "react";
import { ThemePicker } from "./ThemePicker";
import { useWorkspace, useWorkspaceActions } from "./WorkspaceProvider";
import type { Open } from "./useBoardDialog";

const panelId = "workspace-switcher";

export function WorkspaceTrigger({ header = false }: { header?: boolean }) {
  const { auth } = useWorkspace();
  if (auth?.status !== "authenticated") return null;
  const name =
    auth.workspaces.find((ws) => ws.id === auth.activeWorkspaceId)?.name ??
    "Workspace";

  return (
    <button
      type="button"
      popoverTarget={panelId}
      // WebKit doesn't focus clicked buttons. Give the popover a return target.
      onClick={(event) => event.currentTarget.focus()}
      aria-label={`Switch workspace: ${name}`}
      title={name}
      className={
        header
          ? "flex items-center gap-1 rounded-control px-1 hover:bg-sidebar-hover"
          : "flex w-full items-center gap-2.5 rounded-control p-2 text-left hover:bg-sidebar-hover"
      }
    >
      <span
        aria-hidden="true"
        className="grid size-8 shrink-0 place-items-center rounded-lg bg-selected font-serif text-lg text-selected-ink"
      >
        {Array.from(name)[0]?.toUpperCase()}
      </span>
      {!header && (
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">{name}</span>
          <span className="block truncate text-xs font-normal text-muted">
            {auth.user?.name} ·{" "}
            <span className="capitalize">{auth.activeRole}</span>
          </span>
        </span>
      )}
      <svg
        aria-hidden="true"
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      >
        <path d="m4 6 4-4 4 4M4 10l4 4 4-4" />
      </svg>
    </button>
  );
}

export function WorkspaceSwitcher({
  open,
  compact,
}: {
  open: Open;
  compact: boolean;
}) {
  const { auth } = useWorkspace();
  const store = useWorkspaceActions();
  const panel = useRef<HTMLDivElement>(null);
  if (auth?.status !== "authenticated") return null;

  return (
    <div
      id={panelId}
      ref={panel}
      popover="auto"
      role="group"
      aria-label="Workspace and account"
      className={`fixed inset-auto top-15 right-3 m-0 max-h-[calc(100dvh-5rem)] w-[min(18rem,calc(100vw-1.5rem))] overflow-y-auto rounded-panel border border-solid border-line bg-surface p-2 text-ink shadow-dialog md:right-auto ${compact ? "md:left-20" : "md:top-auto md:bottom-20 md:left-3"}`}
    >
      <p className="px-3 py-2 text-sm text-muted">
        {auth.user?.name} ·{" "}
        <span className="capitalize">{auth.activeRole}</span>
      </p>
      <div
        role="group"
        aria-label="Workspaces"
        className="border-0 border-y border-solid border-line py-1"
      >
        {auth.workspaces.map((ws) => {
          const current = ws.id === auth.activeWorkspaceId;
          return (
            <button
              key={ws.id}
              type="button"
              aria-pressed={current}
              className="account-action flex items-center justify-between gap-2 aria-pressed:text-selected-ink"
              onClick={() => {
                panel.current?.hidePopover();
                if (!current) void store.selectWorkspace?.(ws.id);
              }}
            >
              <span>
                {ws.name}{" "}
                <span className="text-xs font-normal text-muted">
                  ({ws.role})
                </span>
              </span>
              {current && <span aria-hidden="true">✓</span>}
            </button>
          );
        })}
      </div>
      <div className="px-3 py-2">
        <ThemePicker />
      </div>
      <button
        type="button"
        className="account-action"
        onClick={(event) => {
          // Closing with focus inside restores the trigger before the dialog opens.
          event.currentTarget.focus();
          panel.current?.hidePopover();
          open({ type: "workspace-access" });
        }}
      >
        Workspace &amp; access
      </button>
      <button
        type="button"
        className="account-action"
        onClick={() => {
          panel.current?.hidePopover();
          void store.logout?.();
        }}
      >
        Sign out
      </button>
    </div>
  );
}
