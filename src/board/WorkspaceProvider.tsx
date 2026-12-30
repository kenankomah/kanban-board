"use client";
import {
  createContext,
  useContext,
  useEffect,
  useReducer,
  type Dispatch,
  type ReactNode,
} from "react";
import {
  initialWorkspace,
  reducer,
  workspaceSchema,
  type Action,
  type Workspace,
} from "./model";

const key = "kanban.workspace.v1";
const WorkspaceContext = createContext<{
  board: Workspace["boards"][number] | undefined;
  boards: Workspace["boards"];
  dispatch: Dispatch<Action>;
} | null>(null);

export function useWorkspace() {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error("WorkspaceProvider is missing");
  return context;
}

type Session = {
  workspace: Workspace;
  storage: "loading" | "available" | "failed";
};
function sessionReducer(
  session: Session,
  action: Action | { type: "load"; session: Session },
): Session {
  if (action.type === "load") return action.session;
  return { ...session, workspace: reducer(session.workspace, action) };
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [{ workspace, storage }, dispatch] = useReducer(sessionReducer, {
    workspace: initialWorkspace,
    storage: "loading",
  });

  useEffect(() => {
    try {
      const saved = localStorage.getItem(key);
      const workspace =
        saved === null
          ? initialWorkspace
          : workspaceSchema.parse(JSON.parse(saved));
      dispatch({ type: "load", session: { workspace, storage: "available" } });
    } catch {
      dispatch({
        type: "load",
        session: { workspace: initialWorkspace, storage: "failed" },
      });
    }
  }, []);
  useEffect(() => {
    if (storage !== "available") return;
    try {
      localStorage.setItem(key, JSON.stringify(workspace));
    } catch {
      dispatch({ type: "load", session: { workspace, storage: "failed" } });
    }
  }, [workspace, storage]);
  const { boards, activeId } = workspace;
  const board = boards.find((b) => b.id === activeId);
  return (
    <WorkspaceContext.Provider value={{ boards, board, dispatch }}>
      {storage === "failed" && (
        <p role="alert">
          Browser storage is unavailable or invalid. Changes may be lost on
          reload.
        </p>
      )}
      <div className="workspace" inert={storage === "loading"}>
        {children}
      </div>
    </WorkspaceContext.Provider>
  );
}
