import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useWorkspaceActions } from "./WorkspaceProvider";

export type View =
  | {
      type:
        | "backups"
        | "boards"
        | "board-actions"
        | "create-board"
        | "edit-board"
        | "delete-board"
        | "create-task";
    }
  | { type: "view-task" | "edit-task" | "delete-task"; id: string };
export type Open = (view: View | null) => void;
export type Complete = (message: string, taskId?: string) => void;
export const taskElementId = (id: string) => "task-" + id;

export function useBoardDialog(reveal: (id: string) => void) {
  const { setEditing } = useWorkspaceActions();
  const [view, setView] = useState<View | null>(null);
  const [announcement, announce] = useState("");
  const target = useRef<string | null>(null);
  const open = useCallback<Open>(
    (next) => {
      setEditing(next !== null);
      if (next) announce("");
      setView(next);
    },
    [setEditing],
  );
  const complete: Complete = (message, id) => {
    if (id) reveal(id);
    target.current = id ? taskElementId(id) : "board-heading";
    announce(message);
    open(null);
  };
  useLayoutEffect(() => {
    if (view || !target.current) return;
    const element =
      document.getElementById(target.current) ??
      document.getElementById("board-heading");
    target.current = null;
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [view]);
  return { view, open, complete, announcement };
}
