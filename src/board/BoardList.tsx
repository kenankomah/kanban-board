import { useLayoutEffect, useRef } from "react";
import { useWorkspace } from "./WorkspaceProvider";
import type { Open } from "./useBoardDialog";
export function BoardList({ open }: { open: Open }) {
  const { board, boards, dispatch } = useWorkspace();
  const active = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    active.current?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [board?.id]);
  return (
    <nav aria-label="Project boards" className="board-list sidebar">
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

      <button className="create" onClick={() => open({ type: "create-board" })}>
        + New board
      </button>
    </nav>
  );
}
