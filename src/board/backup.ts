import {
  duplicateColumnIndex,
  workspaceSchema,
  type Workspace,
  type Board,
} from "./model";

export const formatVersion = 1;
export const maxImportMiB = 10;
export const maxImportBytes = maxImportMiB * 1024 * 1024;

export function parseWorkspace(raw: string): Workspace {
  const data = JSON.parse(raw);
  if (data.version !== undefined && data.version !== formatVersion)
    throw new Error("Unsupported backup version");
  // Older saved workspaces include the active board. New saves keep that choice per tab.
  return workspaceSchema.parse({
    ...data,
    activeId: data.activeId ?? data.boards[0]?.id ?? null,
  });
}

export function boardWithDuplicateColumns(boards: Board[]) {
  return boards.find(
    (board) => duplicateColumnIndex(board.columns.map((c) => c.name)) >= 0,
  );
}

export function computeBoardsFingerprint(boards: Board[]): string {
  const normalized = JSON.stringify(
    boards.map((board) => ({
      name: board.name.trim(),
      columns: board.columns.map((column) => ({
        name: column.name.trim(),
        tasks: column.tasks.map((task) => ({
          title: task.title.trim(),
          description: task.description,
          subtasks: task.subtasks.map((s) => ({
            title: s.title.trim(),
            isCompleted: s.isCompleted,
          })),
        })),
      })),
    })),
  );
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x01000193);
  }
  return `local-v1-${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

export function readLocalStorageBoards(
  storageKey = "kanban.workspace.v1",
): { boards: Board[]; fingerprint: string } | null {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = parseWorkspace(raw);
    if (parsed.boards.length === 0) return null;
    return {
      boards: parsed.boards,
      fingerprint: computeBoardsFingerprint(parsed.boards),
    };
  } catch {
    return null;
  }
}

export function downloadCopy(workspace: Workspace) {
  const raw = JSON.stringify({ version: formatVersion, ...workspace }, null, 2);
  const file = new Blob([raw], { type: "application/json" });
  if (
    file.size > maxImportBytes &&
    !window.confirm(
      `This backup exceeds the ${maxImportMiB} MiB import limit. You won't be able to import it into Folio as-is. Download it anyway?`,
    )
  )
    return;

  const link = document.createElement("a");
  const url = URL.createObjectURL(file);
  link.href = url;
  link.download = "kanban-backup.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Import into new boards so references in the existing workspace stay intact.
export function appendCopies(current: Workspace, boards: Board[]): Workspace {
  const names = new Set(current.boards.map((b) => b.name));
  const nextCopy = new Map<string, number>();
  const copies = boards.map((board) => {
    let name = board.name;
    if (names.has(name)) {
      let n = nextCopy.get(board.name) ?? 1;
      do {
        name = `${board.name} (copy ${n++})`;
      } while (names.has(name));
      nextCopy.set(board.name, n);
    }
    names.add(name);
    return {
      id: crypto.randomUUID(),
      name,
      columns: board.columns.map((column) => ({
        ...column,
        id: crypto.randomUUID(),
        tasks: column.tasks.map((task) => ({
          ...task,
          id: crypto.randomUUID(),
          subtasks: task.subtasks.map((sub) => ({
            ...sub,
            id: crypto.randomUUID(),
          })),
        })),
      })),
    };
  });
  return {
    boards: [...current.boards, ...copies],
    activeId: copies[0]?.id ?? current.activeId,
  };
}
