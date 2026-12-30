import { useCallback, useState } from "react";
import type { Column } from "./model";
import { useWorkspaceActions } from "./WorkspaceProvider";
export const pageSize = 100;
export const previewSize = 3;
export function taskPage(index: number, count: number) {
  return count <= pageSize && index >= previewSize
    ? -1
    : Math.floor(index / pageSize);
}
export type Pages = Record<string, number>;
export type ShowPage = (id: string, page: number) => void;
export function lastPage(column: Column) {
  return Math.max(0, Math.ceil(column.tasks.length / pageSize) - 1);
}
export function useColumnPages() {
  const { getWorkspace } = useWorkspaceActions();
  const [pages, setPages] = useState<Pages>({});
  const showPage = useCallback<ShowPage>((id, page) => {
    setPages((old) => ((old[id] ?? 0) === page ? old : { ...old, [id]: page }));
  }, []);
  function reveal(id: string) {
    const { boards, activeId } = getWorkspace();
    const board = boards.find((b) => b.id === activeId);
    for (const column of board?.columns ?? []) {
      const index = column.tasks.findIndex((t) => t.id === id);
      if (index < 0) continue;
      if (pages[column.id] !== -1)
        showPage(column.id, taskPage(index, column.tasks.length));
      break;
    }
  }
  return { pages, showPage, reveal };
}
