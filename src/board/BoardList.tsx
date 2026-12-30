import { useLayoutEffect, useRef } from "react";
import { useWorkspace } from "./WorkspaceProvider";
import type { Open } from "./useBoardDialog";
export function BoardList({
  open,
  sidebar = false,
}: {
  open: Open;
  sidebar?: boolean;
}) {
  const { board, boards, dispatch } = useWorkspace();
  const active = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (sidebar)
      active.current?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [sidebar, board?.id]);
  return (
    <nav
      aria-label="Project boards"
      className={sidebar ? "board-list sidebar" : "board-list"}
    >
      <h2>All boards ({boards.length})</h2>
      {boards.map((b, index) => (
        <button
          key={b.id}
          ref={board === b ? active : undefined}
          aria-current={board === b ? "page" : undefined}
          onClick={() => {
            dispatch({ type: "select", id: b.id });
            open(null);
          }}
        >
          {sidebar && (
            <span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
          )}
          <span>{b.name}</span>
        </button>
      ))}

      <button className="create" onClick={() => open({ type: "create-board" })}>
        {sidebar ? "+ New board" : "+ Create New Board"}
      </button>
    </nav>
  );
}
