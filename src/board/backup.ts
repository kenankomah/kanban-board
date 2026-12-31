import {
  deriveKeyPrefix,
  isValidKeyPrefix,
  MAX_BOARD_KEY_PREFIX_LENGTH,
  normalizeKeyPrefix,
} from "../../shared/contracts";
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

export function downloadCopy(workspace: Workspace) {
  const raw = JSON.stringify({ version: formatVersion, ...workspace }, null, 2);
  const file = new Blob([raw], { type: "application/json" });
  if (
    file.size > maxImportBytes &&
    !window.confirm(
      `This backup exceeds the ${maxImportMiB} MiB import limit. You won't be able to import it into AgentLane as-is. Download it anyway?`,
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
  const usedPrefixes = new Set(
    current.boards.map((b) =>
      normalizeKeyPrefix(b.keyPrefix ?? deriveKeyPrefix(b.name)),
    ),
  );
  const nextCopy = new Map<string, number>();
  const nextPrefixSuffix = new Map<string, number>();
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

    const basePrefix =
      board.keyPrefix && isValidKeyPrefix(board.keyPrefix)
        ? normalizeKeyPrefix(board.keyPrefix)
        : deriveKeyPrefix(name);
    let keyPrefix = basePrefix;
    if (usedPrefixes.has(keyPrefix)) {
      let suffix = nextPrefixSuffix.get(basePrefix) ?? 2;
      while (true) {
        const suffixText = String(suffix);
        const maxBaseLen = Math.max(
          1,
          MAX_BOARD_KEY_PREFIX_LENGTH - suffixText.length,
        );
        const candidate = `${basePrefix.slice(0, maxBaseLen)}${suffixText}`;
        suffix += 1;
        if (!usedPrefixes.has(candidate)) {
          keyPrefix = candidate;
          nextPrefixSuffix.set(basePrefix, suffix);
          break;
        }
      }
    }
    usedPrefixes.add(keyPrefix);

    return {
      id: crypto.randomUUID(),
      name,
      keyPrefix,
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
