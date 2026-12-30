import { useWorkspace } from "./WorkspaceProvider";
import type { Open } from "./useBoardDialog";
export function BoardList({ open }: { open: Open }) {
  const { board, boards, dispatch } = useWorkspace();
  return (
    <nav aria-label="Project boards">
      <h2>All boards ({boards.length})</h2>
      {boards.map((b) => (
        <button
          key={b.id}
          aria-current={board === b ? "page" : undefined}
          onClick={() => {
            dispatch({ type: "select", id: b.id });
            open(null);
          }}
        >
          {b.name}
        </button>
      ))}
      <button className="create" onClick={() => open({ type: "create-board" })}>
        + Create New Board
      </button>
    </nav>
  );
}
