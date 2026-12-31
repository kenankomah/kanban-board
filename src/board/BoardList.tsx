import { useLayoutEffect, useRef } from "react";
import { useWorkspace } from "./WorkspaceProvider";
import { WorkspaceTrigger } from "./WorkspaceSwitcher";
import { ThemePicker } from "./ThemePicker";
import type { Open } from "./useBoardDialog";

export function BoardList({ open }: { open: Open }) {
  const { board, boards, dispatch, auth, canWrite } = useWorkspace();
  const active = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    active.current?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [board?.id]);

  return (
    <div className="sidebar flex min-h-0 max-h-[36vh] min-w-0 flex-col border-0 border-solid border-line bg-sidebar md:max-h-none md:w-sidebar md:border-r">
      <nav
        aria-label="Project boards"
        className="flex min-h-0 flex-1 flex-col overflow-y-auto border-0 border-solid border-line px-3.5 py-4 max-md:border-b md:pt-9 [&>*]:shrink-0"
      >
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
        {!auth && (
          <div className="mt-auto border-0 border-t border-solid border-line pt-3">
            <ThemePicker />
          </div>
        )}
      </nav>
      {auth?.status === "authenticated" && (
        <div className="mx-3 hidden shrink-0 border-0 border-t border-solid border-line py-3 md:block">
          <WorkspaceTrigger />
        </div>
      )}
    </div>
  );
}
