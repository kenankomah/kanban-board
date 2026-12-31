import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useWorkspaceActions } from "./WorkspaceProvider";

export type View =
  | {
      type:
        | "ask-board"
        | "backups"
        | "board-actions"
        | "board-activity"
        | "create-board"
        | "create-from-brief"
        | "delete-board"
        | "github-integration"
        | "how-to-guide"
        | "sprint-planner"
        | "workspace-access";
    }
  | { type: "edit-board"; addColumn?: boolean; editColumnId?: string }
  | { type: "create-task"; columnId?: string }
  | { type: "view-task" | "edit-task" | "delete-task"; id: string };
export type Open = (view: View | null) => void;
export type Complete = (message: string, taskId?: string) => void;
export const taskElementId = (id: string) => "task-" + id;

export function useBoardDialog(reveal: (id: string) => void) {
  const { setEditing } = useWorkspaceActions();
  const [view, setView] = useState<View | null>(null);
  const [announcement, announce] = useState("");
  const target = useRef<(() => HTMLElement | null) | null>(null);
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
    target.current = () => {
      if (id) return document.getElementById(taskElementId(id));
      if (view?.type === "edit-board") {
        if (view.editColumnId)
          return document.getElementById(`edit-column-${view.editColumnId}`);
        if (view.addColumn) {
          const actions =
            document.querySelectorAll<HTMLButtonElement>("[data-add-task]");
          return actions.item(actions.length - 1);
        }
      }
      return null;
    };
    announce(message);
    open(null);
  };
  useLayoutEffect(() => {
    if (view || !target.current) return;
    const element =
      target.current() ?? document.getElementById("board-heading");
    target.current = null;
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [view]);
  return { view, open, complete, announcement };
}
