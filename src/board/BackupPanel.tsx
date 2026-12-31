import { useRef, useState } from "react";
import {
  boardWithDuplicateColumns,
  maxImportBytes,
  maxImportMiB,
  parseWorkspace,
} from "./backup";
import { BackupDownload } from "./BackupDownload";
import type { Board } from "./model";
import { useWorkspaceActions } from "./WorkspaceProvider";

export function BackupPanel({ done }: { done: () => void }) {
  const store = useWorkspaceActions();
  const [boards, setBoards] = useState<Board[]>([]);
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);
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

  return (
    <>
      <BackupDownload
        workspace={store.getWorkspace()}
        label="Download backup"
        className="secondary"
      />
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
