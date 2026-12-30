import { useRef, useState } from "react";
import {
  boardWithDuplicateColumns,
  downloadCopy,
  maxImportBytes,
  maxImportMiB,
  parseWorkspace,
  readLocalStorageBoards,
} from "./backup";
import { BackupDownload } from "./BackupDownload";
import type { Board } from "./model";
import { useWorkspaceActions } from "./WorkspaceProvider";

function countBoardItems(boards: Board[]) {
  let columns = 0;
  let tasks = 0;
  for (const board of boards) {
    columns += board.columns.length;
    for (const column of board.columns) {
      tasks += column.tasks.length;
    }
  }
  return { columns, tasks };
}

export function BackupPanel({ done }: { done: () => void }) {
  const store = useWorkspaceActions();
  const [boards, setBoards] = useState<Board[]>([]);
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);
  const [localSaved] = useState(() =>
    store.mode === "api" ? readLocalStorageBoards() : null,
  );
  const [localStatus, setLocalStatus] = useState("");
  const [localError, setLocalError] = useState("");
  const previewId = useRef(0);

  async function preview(file?: File) {
    const id = ++previewId.current;
    setError("");
    setBoards([]);
    if (!file) return;
    if (file.size > maxImportBytes) {
      setError(`Choose a backup of ${maxImportMiB} MiB or less.`);
      return;
    }
    try {
      const raw = await file.text();
      if (id !== previewId.current) return;
      const backup = parseWorkspace(raw);
      if (!backup.boards.length) throw new Error();
      const invalid = boardWithDuplicateColumns(backup.boards);
      if (invalid) {
        setError(
          `Column names must be unique in “${invalid.name}”. Rename the duplicate columns before importing.`,
        );
        return;
      }
      setBoards(backup.boards);
    } catch {
      if (id !== previewId.current) return;
      setError(
        "Choose a supported JSON backup containing at least one board.",
      );
    }
  }

  const localDuplicate = localSaved
    ? boardWithDuplicateColumns(localSaved.boards)
    : undefined;
  const localCounts = localSaved ? countBoardItems(localSaved.boards) : null;

  return (
    <>
      <BackupDownload
        workspace={store.getWorkspace()}
        label="Download backup"
        className="secondary"
      />
      {store.mode === "api" && localSaved && localCounts && (
        <fieldset>
          <legend>Saved browser boards</legend>
          <p>
            Found {localSaved.boards.length} board(s), {localCounts.columns}{" "}
            column(s), and {localCounts.tasks} task(s) saved in this browser.
            Local data stays untouched until you verify the imported boards.
          </p>
          <div className="row">
            <button
              type="button"
              className="secondary"
              onClick={() =>
                downloadCopy({
                  boards: localSaved.boards,
                  activeId: localSaved.boards[0]?.id ?? null,
                })
              }
            >
              Download browser backup
            </button>
            <button
              type="button"
              className="primary"
              disabled={importing || Boolean(localDuplicate)}
              onClick={async () => {
                setLocalError("");
                setLocalStatus("");
                setImporting(true);
                const result = await store.importBoards(localSaved.boards, {
                  idempotencyKey: localSaved.fingerprint,
                });
                setImporting(false);
                if (!result.ok) {
                  setLocalError(
                    result.message ?? "Could not import browser boards.",
                  );
                  return;
                }
                if (result.duplicate) {
                  setLocalStatus(
                    result.message ??
                      "These browser boards were already imported.",
                  );
                  return;
                }
                setLocalStatus(
                  result.message ??
                    `Imported ${localSaved.boards.length} board(s) to the server.`,
                );
              }}
            >
              {importing ? "Importing…" : "Import browser boards"}
            </button>
          </div>
          {localDuplicate && (
            <p role="alert">
              Column names must be unique in “{localDuplicate.name}”. Download a
              browser backup and fix duplicates before importing.
            </p>
          )}
          {localError && <p role="alert">{localError}</p>}
          {localStatus && <p role="status">{localStatus}</p>}
        </fieldset>
      )}
      <label>
        Import backup
        <input
          type="file"
          accept=".json,application/json"
          onChange={(e) => void preview(e.target.files?.[0])}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {boards.length > 0 && (
        <>
          <p>
            Import {boards.length} board(s) as new copies. Your existing boards
            will stay unchanged.
          </p>
          <button
            className="primary"
            disabled={importing}
            onClick={async () => {
              setImporting(true);
              const result = await store.importBoards(boards);
              setImporting(false);
              if (result.ok) done();
              else
                setError(
                  result.message ??
                    "Resolve the storage warning before importing.",
                );
            }}
          >
            Import as copies
          </button>
        </>
      )}
    </>
  );
}
