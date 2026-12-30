import { useId } from "react";
import { boardWithDuplicateColumns, downloadCopy } from "./backup";
import type { Workspace } from "./model";

export function BackupDownload({
  workspace,
  label,
  className,
}: {
  workspace: Workspace;
  label: string;
  className?: string;
}) {
  const warningId = useId();
  const invalid = boardWithDuplicateColumns(workspace.boards);
  return (
    <>
      {invalid && (
        <p id={warningId}>
          “{invalid.name}” has duplicate column names. You can download a copy,
          but you must rename duplicate columns before importing it.
        </p>
      )}
      <button
        className={className}
        aria-describedby={invalid ? warningId : undefined}
        onClick={() => downloadCopy(workspace)}
      >
        {label}
      </button>
    </>
  );
}
