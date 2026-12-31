import { ActivityPanel } from "./ActivityPanel";
import { AskBoardPanel } from "./AskBoardPanel";
import { BackupPanel } from "./BackupPanel";
import { BriefImportPanel } from "./BriefImportPanel";
import { Dialog } from "./Dialog";
import { GitHubIntegrationPanel } from "./GitHubIntegrationPanel";
import { HowToGuide } from "./HowToGuide";
import {
  SprintPlannerPanel,
  type ActiveSprintPreview,
} from "./SprintPlannerPanel";
import { TaskDetails } from "./TaskDetails";
import { WorkspacePanel } from "./WorkspacePanel";
import { BoardForm, TaskForm } from "./Forms";
import { locate, type Board, type Task } from "./model";
import type { WebMcpStatus } from "./webmcp";
import { useWorkspaceActions, useWorkspace } from "./WorkspaceProvider";
import type { Complete, Open, View } from "./useBoardDialog";

const titles = {
  "ask-board": "Ask this board",
  backups: "Backups",
  "board-actions": "Board actions",
  "board-activity": "Board activity",
  "create-board": "Add new board",
  "create-from-brief": "Create board from brief",
  "edit-board": "Edit board",
  "delete-board": "Delete board",
  "create-task": "Add new task",
  "edit-task": "Edit task",
  "delete-task": "Delete task",
  "github-integration": "GitHub integration",
  "how-to-guide": "How to use AgentLane — step-by-step guide",
  "sprint-planner": "Sprint planner & summaries",
  "view-task": "View task",
  "workspace-access": "Workspace & access",
} satisfies Record<View["type"], string>;

function ConfirmDelete({
  board,
  task,
  complete,
  close,
}: {
  board: Board;
  task?: Task;
  complete: Complete;
  close: () => void;
}) {
  const { dispatch } = useWorkspaceActions();
  function remove() {
    if (!task) {
      dispatch({ type: "deleteBoard", id: board.id });
      complete("Board deleted");
      return;
    }
    const tasks = board.columns.flatMap((c) => c.tasks);
    const index = tasks.indexOf(task);
    const neighbor = tasks[index + 1] ?? tasks[index - 1];
    dispatch({ type: "deleteTask", id: task.id });
    complete("Task deleted", neighbor?.id);
  }
  return (
    <>
      <p>
        Permanently delete “{task?.title ?? board.name}” and all its{" "}
        {task ? "subtasks" : "columns and tasks"}?
      </p>
      <div className="row">
        <button className="secondary" onClick={close}>
          Cancel
        </button>
        <button className="danger" onClick={remove}>
          Delete
        </button>
      </div>
    </>
  );
}

export function BoardDialog({
  view,
  open,
  complete,
  onToggleFilters,
  webMcpStatus,
  activePreview,
  onSetPreview,
}: {
  view: View;
  open: Open;
  complete: Complete;
  onToggleFilters?: () => void;
  webMcpStatus?: WebMcpStatus;
  activePreview?: ActiveSprintPreview | null;
  onSetPreview?: (next: ActiveSprintPreview | null) => void;
}) {
  const { board, auth, canWrite, canDeleteBoard } = useWorkspace();
  const store = useWorkspaceActions();
  const close = () => open(null);
  const resolvedId =
    "id" in view ? (store.resolveId?.(view.id) ?? view.id) : undefined;
  const found = board && resolvedId ? locate(board, resolvedId) : undefined;
  function content() {
    switch (view.type) {
      case "workspace-access":
        return <WorkspacePanel close={close} />;
      case "ask-board":
        return board && <AskBoardPanel board={board} open={open} />;
      case "sprint-planner":
        return (
          board && (
            <SprintPlannerPanel
              board={board}
              open={open}
              complete={complete}
              close={close}
              activePreview={activePreview ?? null}
              onSetPreview={(next) => onSetPreview?.(next)}
            />
          )
        );
      case "board-activity":
        return board && <ActivityPanel board={board} />;
      case "github-integration":
        return board && <GitHubIntegrationPanel board={board} />;
      case "how-to-guide":
        return <HowToGuide compact />;
      case "backups":
        return <BackupPanel done={() => complete("Boards imported")} />;
      case "create-board":
        return <BoardForm close={() => complete("Board created")} />;
      case "create-from-brief":
        return (
          <BriefImportPanel
            close={close}
            done={(name) => complete(`Board "${name}" created from brief`)}
          />
        );
      case "edit-board":
        return (
          board && (
            <BoardForm
              board={board}
              addColumn={view.addColumn}
              editColumnId={view.editColumnId}
              close={() => complete("Board updated")}
            />
          )
        );
      case "board-actions":
        return (
          <div className="flex flex-col gap-4">
            {canWrite && (
              <div className="action-group flex flex-col gap-2">
                <p className="action-group-label">Board</p>
                <button
                  className="secondary"
                  onClick={() => open({ type: "edit-board" })}
                >
                  Edit board
                </button>
                <button
                  className="secondary"
                  onClick={() => open({ type: "edit-board", addColumn: true })}
                >
                  + New Column
                </button>
                {auth?.status === "authenticated" && (
                  <button
                    className="secondary"
                    onClick={() => open({ type: "create-from-brief" })}
                  >
                    Create board from brief
                  </button>
                )}
              </div>
            )}
            {auth?.status === "authenticated" && board && (
              <div className="action-group flex flex-col gap-2">
                <p className="action-group-label">AI &amp; integrations</p>
                <button
                  className="secondary"
                  onClick={() => open({ type: "sprint-planner" })}
                >
                  Sprint planner &amp; summaries
                </button>
                <button
                  className="secondary"
                  onClick={() => open({ type: "ask-board" })}
                >
                  Ask this board
                </button>
                <button
                  className="secondary"
                  onClick={() => open({ type: "board-activity" })}
                >
                  Board activity
                </button>
                <button
                  className="secondary"
                  onClick={() => open({ type: "github-integration" })}
                >
                  GitHub integration
                </button>
              </div>
            )}
            <div className="action-group flex flex-col gap-2">
              <p className="action-group-label">Tools</p>
              {board && onToggleFilters && (
                <button
                  className="secondary"
                  onClick={() => {
                    onToggleFilters();
                    close();
                  }}
                >
                  Filter &amp; highlight tasks
                </button>
              )}
              <button
                className="secondary"
                onClick={() => open({ type: "backups" })}
              >
                Backups
              </button>
              <button
                className="secondary"
                onClick={() => open({ type: "how-to-guide" })}
              >
                How-to guide
              </button>
            </div>
            {canDeleteBoard && (
              <div className="action-group flex flex-col gap-2 border-0 border-t border-solid border-line pt-3">
                <button
                  className="danger text-center"
                  onClick={() => open({ type: "delete-board" })}
                >
                  Delete board
                </button>
              </div>
            )}
            {webMcpStatus?.available && (
              <p className="mx-0 mt-1.5 mb-0 text-[0.82rem] text-muted">
                Browser tools active ({webMcpStatus.registeredTools.length}{" "}
                WebMCP{" "}
                {webMcpStatus.registeredTools.length === 1 ? "tool" : "tools"}{" "}
                via <code>{webMcpStatus.hostKind}</code>)
              </p>
            )}
          </div>
        );
      case "delete-board":
        return (
          board && (
            <ConfirmDelete board={board} close={close} complete={complete} />
          )
        );
      case "delete-task":
        return (
          board &&
          found && (
            <ConfirmDelete
              board={board}
              task={found.task}
              close={close}
              complete={complete}
            />
          )
        );
      case "create-task":
        return board?.columns.length ? (
          <TaskForm
            board={board}
            column={
              board.columns.find((c) => c.id === view.columnId) ??
              board.columns[0]
            }
            complete={complete}
          />
        ) : null;
      case "edit-task":
        return (
          board &&
          found && <TaskForm board={board} {...found} complete={complete} />
        );
      case "view-task":
        return (
          board &&
          found && (
            <TaskDetails
              board={board}
              {...found}
              open={open}
              complete={complete}
            />
          )
        );
      default:
        return view satisfies never;
    }
  }
  const wideViews = new Set<View["type"]>([
    "ask-board",
    "board-activity",
    "create-from-brief",
    "github-integration",
    "how-to-guide",
    "sprint-planner",
    "workspace-access",
  ]);
  return (
    <Dialog
      wide={wideViews.has(view.type)}
      title={
        view.type === "view-task" && found
          ? found.task.title
          : titles[view.type]
      }
      close={close}
    >
      {content()}
    </Dialog>
  );
}
