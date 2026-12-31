import { useEffect, useMemo, useState, type FormEvent } from "react";
import type {
  RefineTaskResponse,
  TaskCommentDto,
  TaskGitHubActivityResponse,
} from "../../shared/contracts";
import { Status } from "./Forms";
import { TaskProgress } from "./TaskProgress";
import { useWorkspace, useWorkspaceActions } from "./WorkspaceProvider";
import type { Board, Column, Task } from "./model";
import type { Complete, Open } from "./useBoardDialog";

export function TaskDetails({
  board,
  column,
  task,
  open,
  complete,
}: {
  board: Board;
  column: Column;
  task: Task;
  open: Open;
  complete: Complete;
}) {
  const store = useWorkspaceActions();
  const { canWrite } = useWorkspace();
  const [to, setTo] = useState(column.id);

  // Phase 3: AI task refinement state
  const [instruction, setInstruction] = useState("");
  const [refining, setRefining] = useState(false);
  const [applying, setApplying] = useState(false);
  const [refineError, setRefineError] = useState("");
  const [refinement, setRefinement] = useState<RefineTaskResponse | null>(null);
  const [acceptDescription, setAcceptDescription] = useState(true);
  const [acceptedSubtaskIndexes, setAcceptedSubtaskIndexes] = useState<
    number[]
  >([]);
  const [acceptedCriteriaIndexes, setAcceptedCriteriaIndexes] = useState<
    number[]
  >([]);

  // Phase 4: Task comments & review evidence (API mode only)
  const [comments, setComments] = useState<TaskCommentDto[]>([]);
  const [commentBody, setCommentBody] = useState("");
  const [commentError, setCommentError] = useState("");
  const [postingComment, setPostingComment] = useState(false);

  // Phase 9: Linked GitHub PRs, commits, checks, and async diff summaries
  const [githubActivity, setGithubActivity] =
    useState<TaskGitHubActivityResponse | null>(null);

  const isApiMode = store.mode === "api" && Boolean(store.apiClient);

  useEffect(() => {
    if (!isApiMode || !store.apiClient) return;
    let active = true;
    store.apiClient
      .listTaskComments(task.id)
      .then((rows) => {
        if (active) setComments(rows);
      })
      .catch(() => {
        /* Comments are optional if task is still unsynced. */
      });
    store.apiClient
      .getTaskGitHubActivity(task.id)
      .then((data) => {
        if (active) setGithubActivity(data);
      })
      .catch(() => {
        /* GitHub activity is optional if task is still unsynced. */
      });
    return () => {
      active = false;
    };
  }, [isApiMode, store.apiClient, task.id]);

  // Append incoming real-time comments & refresh GitHub activity on live task updates
  useEffect(() => {
    if (!isApiMode || !store.subscribeRealtimeEvents) return;
    return store.subscribeRealtimeEvents((event) => {
      const incoming = event.payload.comment;
      if (incoming && incoming.taskId === task.id) {
        setComments((prev) => {
          if (prev.some((c) => c.id === incoming.id)) return prev;
          return [...prev, incoming];
        });
      }
      if (
        store.apiClient &&
        event.boardId === board.id &&
        (incoming?.taskId === task.id ||
          event.action.startsWith("github.") ||
          event.action === "task.moved")
      ) {
        void store.apiClient
          .getTaskGitHubActivity(task.id)
          .then((data) => setGithubActivity(data))
          .catch(() => {
            /* ignore transient refresh errors */
          });
      }
    });
  }, [board.id, isApiMode, store, task.id]);

  const dependencies = useMemo(() => {
    const depIds = task.dependsOnTaskIds ?? [];
    if (depIds.length === 0) return [];
    const byId = new Map<string, Task>();
    for (const col of board.columns) {
      for (const item of col.tasks) {
        byId.set(item.id, item);
      }
    }
    return depIds
      .map((id) => byId.get(id))
      .filter((t): t is Task => Boolean(t));
  }, [board.columns, task.dependsOnTaskIds]);

  const canRefine = canWrite && isApiMode;

  async function handleAddComment(event: FormEvent) {
    event.preventDefault();
    if (!store.apiClient || !commentBody.trim()) return;
    setCommentError("");
    setPostingComment(true);
    try {
      const created = await store.apiClient.addTaskComment(task.id, {
        body: commentBody.trim(),
      });
      setComments((prev) => [...prev, created]);
      setCommentBody("");
    } catch (error) {
      setCommentError(
        error instanceof Error ? error.message : "Could not post comment.",
      );
    } finally {
      setPostingComment(false);
    }
  }

  async function runRefinement() {
    if (!store.apiClient) return;
    setRefineError("");
    setRefining(true);
    try {
      const response = await store.apiClient.refineTask(task.id, {
        instruction: instruction.trim() || undefined,
      });
      setRefinement(response);
      setAcceptDescription(
        response.proposal.description.trim() !== task.description.trim(),
      );
      setAcceptedSubtaskIndexes(response.proposal.subtasks.map((_, i) => i));
      setAcceptedCriteriaIndexes(
        response.proposal.acceptanceCriteria.map((_, i) => i),
      );
    } catch (error) {
      setRefineError(
        error instanceof Error
          ? error.message
          : "Could not generate an AI refinement.",
      );
    } finally {
      setRefining(false);
    }
  }

  function toggleIndex(current: number[], idx: number): number[] {
    return current.includes(idx)
      ? current.filter((item) => item !== idx)
      : [...current, idx].sort((a, b) => a - b);
  }

  async function applyRefinement() {
    if (!store.apiClient || !refinement) return;
    const selectedSubtasks = refinement.proposal.subtasks.filter((_, idx) =>
      acceptedSubtaskIndexes.includes(idx),
    );
    const selectedCriteria = refinement.proposal.acceptanceCriteria.filter(
      (_, idx) => acceptedCriteriaIndexes.includes(idx),
    );

    if (
      !acceptDescription &&
      selectedSubtasks.length === 0 &&
      selectedCriteria.length === 0
    ) {
      setRefineError("Select at least one proposed change to apply.");
      return;
    }

    setRefineError("");
    setApplying(true);
    try {
      const nextSubtasks =
        selectedSubtasks.length > 0
          ? [
              ...task.subtasks.map((s) => ({
                id: s.id,
                title: s.title,
                isCompleted: s.isCompleted,
              })),
              ...selectedSubtasks.map((s) => ({
                title: s.title,
                isCompleted: false,
              })),
            ]
          : undefined;

      const existingCriteria = task.acceptanceCriteria ?? [];
      const existingCriteriaLower = new Set(
        existingCriteria.map((c) => c.trim().toLowerCase()),
      );
      const mergedCriteria =
        selectedCriteria.length > 0
          ? [
              ...existingCriteria,
              ...selectedCriteria.filter(
                (c) => !existingCriteriaLower.has(c.trim().toLowerCase()),
              ),
            ]
          : undefined;

      const updatedBoard = await store.apiClient.updateTask(task.id, {
        ...(acceptDescription
          ? { description: refinement.proposal.description }
          : {}),
        ...(nextSubtasks ? { subtasks: nextSubtasks } : {}),
        ...(mergedCriteria ? { acceptanceCriteria: mergedCriteria } : {}),
        expectedBoardRevision: board.revision ?? refinement.boardRevision,
      });

      store.syncBoardFromServer?.(updatedBoard);
      setRefinement(null);
      complete("AI refinement applied", task.id);
    } catch (error) {
      setRefineError(
        error instanceof Error
          ? error.message
          : "Could not apply selected refinement changes.",
      );
    } finally {
      setApplying(false);
    }
  }

  return (
    <>
      {(task.priority || task.assigneeLabel) && (
        <div className="flex flex-wrap gap-1.5">
          {task.priority && (
            <span className="badge">Priority: {task.priority}</span>
          )}
          {task.assigneeLabel && (
            <span className="badge badge-inferred">
              {task.assigneeType === "agent" ? "Agent" : "Assignee"}:{" "}
              {task.assigneeLabel}
            </span>
          )}
        </div>
      )}

      {task.description && <p className="whitespace-pre-wrap">{task.description}</p>}

      {dependencies.length > 0 && (
        <section className="task-meta-section" aria-label="Dependencies">
          <h3>Depends on</h3>
          <ul className="m-0 flex list-none flex-wrap gap-1.5 pl-0 text-[0.92rem]">
            {dependencies.map((dep) => (
              <li key={dep.id} className="rounded-md border border-solid border-line px-2 py-1 text-[0.85rem]">
                <strong>{dep.key ?? dep.id}</strong> {dep.title}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(task.acceptanceCriteria?.length ?? 0) > 0 && (
        <section className="task-meta-section" aria-label="Acceptance criteria">
          <h3>Acceptance criteria</h3>
          <ul className="m-0 flex flex-col gap-1 pl-4.5 text-[0.92rem]">
            {task.acceptanceCriteria!.map((criterion, idx) => (
              <li key={`${idx}-${criterion}`}>{criterion}</li>
            ))}
          </ul>
        </section>
      )}

      <fieldset>
        <legend>
          <TaskProgress task={task} />
        </legend>
        {task.subtasks.map((s) => (
          <label className="check" key={s.id}>
            <input
              type="checkbox"
              disabled={!canWrite}
              checked={s.isCompleted}
              onChange={() =>
                store.dispatch({ type: "toggle", id: task.id, subtaskId: s.id })
              }
            />
            <span>{s.title}</span>
          </label>
        ))}
      </fieldset>

      {isApiMode &&
        githubActivity &&
        (githubActivity.links.length > 0 ||
          githubActivity.diffJobs.length > 0) && (
          <section className="task-meta-section" aria-label="GitHub activity">
            <h3>GitHub activity</h3>
            {githubActivity.links.length > 0 && (
              <ul className="detail-list">
                {githubActivity.links.map((link) => (
                  <li key={link.id} className="github-link-item">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <span className="badge">
                          {link.kind === "pull_request"
                            ? "PR"
                            : link.kind === "commit"
                              ? "Commit"
                              : "Check"}
                        </span>{" "}
                        {link.url ? (
                          <a
                            href={link.url}
                            target="_blank"
                            rel="noreferrer"
                            className="font-semibold text-ink underline underline-offset-2"
                          >
                            {link.title}
                          </a>
                        ) : (
                          <strong>{link.title}</strong>
                        )}
                      </span>
                      <span className="badge badge-inferred">
                        {link.checkConclusion ?? link.state}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2.5 text-[0.8rem] text-muted">
                      {link.headSha && (
                        <span>
                          SHA <code>{link.headSha.slice(0, 7)}</code>
                        </span>
                      )}
                      {link.branch && (
                        <span>
                          Branch <code>{link.branch}</code>
                        </span>
                      )}
                      {link.authorLogin && <span>by {link.authorLogin}</span>}
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {githubActivity.diffJobs.length > 0 && (
              <div className="flex flex-col gap-3">
                {githubActivity.diffJobs.map((job) => (
                  <article key={job.id} className="github-diff-card">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong>
                        PR #{job.prNumber} diff summary (
                        <code>{job.commitSha.slice(0, 7)}</code>)
                      </strong>
                      <span className="badge">{job.status}</span>
                    </div>
                    {job.summary && <p className="summary">{job.summary}</p>}
                    {job.criteriaChecklist.length > 0 && (
                      <ul className="detail-list text-[0.85rem] leading-[1.4]">
                        {job.criteriaChecklist.map((item, idx) => (
                          <li key={`${idx}-${item.criterion}`}>
                            <span className="badge">{item.status}</span>{" "}
                            <strong>{item.criterion}</strong> — {item.evidence}
                          </li>
                        ))}
                      </ul>
                    )}
                    {job.omittedFiles.length > 0 && (
                      <p className="github-omitted-note mx-0 mt-1 mb-0 text-[0.8rem] text-muted">
                        Omitted files ({job.omittedFiles.length}):{" "}
                        {job.omittedFiles.join(", ")}
                        {job.omissionReason ? ` (${job.omissionReason})` : ""}
                      </p>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

      {isApiMode && (comments.length > 0 || canWrite) && (
        <section className="task-meta-section" aria-label="Task comments">
          <h3>Comments &amp; review evidence ({comments.length})</h3>
          {comments.length > 0 && (
            <ul className="detail-list">
              {comments.map((comment) => (
                <li className="flex flex-col gap-1 rounded-lg border border-solid border-line bg-paper px-3 py-2.5" key={comment.id}>
                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-[0.82rem]">
                    <span>
                      <strong>{comment.authorLabel}</strong>{" "}
                      {comment.authorType === "agent" && (
                        <span className="badge badge-inferred">agent</span>
                      )}
                    </span>
                    <small>
                      {new Date(comment.createdAt).toLocaleString()}
                    </small>
                  </div>
                  <p className="m-0 text-[0.9rem] whitespace-pre-wrap">{comment.body}</p>
                </li>
              ))}
            </ul>
          )}
          {canWrite && (
            <form onSubmit={handleAddComment}>
              <label>
                Add comment
                <textarea
                  rows={2}
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  placeholder="Add a note or review feedback…"
                />
              </label>
              {commentError && <p role="alert">{commentError}</p>}
              <button
                type="submit"
                className="secondary"
                disabled={postingComment || !commentBody.trim()}
              >
                {postingComment ? "Posting…" : "Post comment"}
              </button>
            </form>
          )}
        </section>
      )}

      {canRefine && (
        <section className="ai-refine flex flex-col gap-2.5 border-0 border-t border-solid border-line pt-3" aria-label="AI task refinement">
          {!refinement ? (
            <div className="flex flex-col gap-2.5">
              <label>
                Refinement focus (optional)
                <input
                  type="text"
                  value={instruction}
                  onChange={(e) => setInstruction(e.target.value)}
                  placeholder="e.g. Focus on edge cases and testability"
                />
              </label>
              <button
                type="button"
                className="secondary"
                disabled={refining || !task.key}
                onClick={() => void runRefinement()}
              >
                {refining ? "Refining with AI…" : "Refine with AI"}
              </button>
              {refineError && <p role="alert">{refineError}</p>}
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              <div className="flex flex-col gap-0.5">
                <h3>Proposed AI refinement</h3>
                <small className="block text-[0.8rem] opacity-75">
                  {refinement.usage.provider} · {refinement.usage.model} ·{" "}
                  {refinement.usage.latencyMs}ms ·{" "}
                  {refinement.usage.inputTokens +
                    refinement.usage.outputTokens}{" "}
                  tokens
                </small>
              </div>
              {refinement.proposal.rationale && (
                <p className="summary">{refinement.proposal.rationale}</p>
              )}

              <div className="flex flex-col gap-2.5">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={acceptDescription}
                    onChange={(e) => setAcceptDescription(e.target.checked)}
                  />
                  <span>
                    <strong>Description</strong>
                  </span>
                </label>
                <div className="flex flex-col gap-1.5 rounded-lg border border-solid border-line p-2.5 text-[0.9rem]">
                  <p className="opacity-75">
                    <strong>Current:</strong>{" "}
                    {task.description.trim() || "(empty)"}
                  </p>
                  <p className="diff-after">
                    <strong>Proposed:</strong> {refinement.proposal.description}
                  </p>
                </div>
              </div>

              {refinement.proposal.subtasks.length > 0 && (
                <div className="flex flex-col gap-2.5">
                  <p>
                    <strong>Proposed subtasks</strong> (added to existing)
                  </p>
                  {refinement.proposal.subtasks.map((sub, idx) => (
                    <label className="check" key={`${idx}-${sub.title}`}>
                      <input
                        type="checkbox"
                        checked={acceptedSubtaskIndexes.includes(idx)}
                        onChange={() =>
                          setAcceptedSubtaskIndexes((prev) =>
                            toggleIndex(prev, idx),
                          )
                        }
                      />
                      <span>+ {sub.title}</span>
                    </label>
                  ))}
                </div>
              )}

              {refinement.proposal.acceptanceCriteria.length > 0 && (
                <div className="flex flex-col gap-2.5">
                  <p>
                    <strong>Proposed acceptance criteria</strong>
                  </p>
                  {refinement.proposal.acceptanceCriteria.map((item, idx) => (
                    <label className="check" key={`${idx}-${item}`}>
                      <input
                        type="checkbox"
                        checked={acceptedCriteriaIndexes.includes(idx)}
                        onChange={() =>
                          setAcceptedCriteriaIndexes((prev) =>
                            toggleIndex(prev, idx),
                          )
                        }
                      />
                      <span>+ {item}</span>
                    </label>
                  ))}
                </div>
              )}

              {refineError && <p role="alert">{refineError}</p>}

              <div className="row">
                <button
                  type="button"
                  className="secondary"
                  disabled={applying}
                  onClick={() => {
                    setRefinement(null);
                    setRefineError("");
                  }}
                >
                  Discard proposal
                </button>
                <button
                  type="button"
                  className="primary"
                  disabled={applying}
                  onClick={() => void applyRefinement()}
                >
                  {applying ? "Applying…" : "Apply selected changes"}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {canWrite ? (
        <>
          <Status columns={board.columns} value={to} change={setTo} />
          {to !== column.id ? (
            <div className="row">
              <button className="secondary" onClick={() => setTo(column.id)}>
                Cancel move
              </button>
              <button
                className="primary"
                onClick={() => {
                  store.dispatch({ type: "move", id: task.id, to });
                  complete("Task moved", task.id);
                }}
              >
                Move task
              </button>
            </div>
          ) : (
            <div className="row">
              <button
                className="secondary"
                onClick={() => open({ type: "edit-task", id: task.id })}
              >
                Edit task
              </button>
              <button
                className="danger"
                onClick={() => open({ type: "delete-task", id: task.id })}
              >
                Delete task
              </button>
            </div>
          )}
        </>
      ) : (
        <p className="summary">
          Status: <strong>{column.name}</strong> (read-only viewer)
        </p>
      )}
    </>
  );
}
