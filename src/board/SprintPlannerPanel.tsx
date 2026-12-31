"use client";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import type {
  BoardSummaryDto,
  BoardSummaryKindDto,
  SprintProposalDto,
  SprintProposalItemDto,
  SummaryScheduleDto,
} from "../../shared/contracts";
import {
  validateSprintProposal,
  type PlannerBoardSnapshot,
} from "../../shared/sprint-planner";
import type { Board } from "./model";
import type { Complete, Open } from "./useBoardDialog";
import { useWorkspace, useWorkspaceActions } from "./WorkspaceProvider";

export type ActiveSprintPreview = {
  boardId: string;
  proposal: SprintProposalDto;
  approvedItemIds: string[];
};

export function boardToPlannerSnapshot(board: Board): PlannerBoardSnapshot {
  return {
    id: board.id,
    revision: board.revision ?? 1,
    columns: board.columns.map((c) => ({
      id: c.id,
      name: c.name,
      category: c.category ?? "custom",
      tasks: c.tasks.map((t) => ({
        id: t.id,
        key: t.key ?? t.id,
        title: t.title,
        priority: t.priority ?? "medium",
        dependsOnTaskIds: t.dependsOnTaskIds ?? [],
      })),
    })),
  };
}

function renderDiffLine(item: SprintProposalItemDto): string {
  switch (item.kind) {
    case "create_task":
      return `New card in ${item.targetColumnName ?? "column"} (${item.after.priority ?? "medium"} priority)${
        item.dependsOnRefs.length > 0
          ? ` · depends on ${item.dependsOnRefs.join(", ")}`
          : ""
      }`;
    case "move_task":
      return `${item.before.columnName ?? "source"} → ${item.after.columnName ?? item.targetColumnName ?? "target"}`;
    case "update_priority":
      return `Priority: ${item.before.priority ?? "medium"} → ${item.after.priority ?? "high"}`;
    case "add_dependency":
      return `Depends on: ${item.dependsOnRefs.join(", ")}`;
  }
}

export function SprintPlannerPanel({
  board,
  open,
  complete,
  close,
  activePreview,
  onSetPreview,
}: {
  board: Board;
  open: Open;
  complete: Complete;
  close: () => void;
  activePreview: ActiveSprintPreview | null;
  onSetPreview: (next: ActiveSprintPreview | null) => void;
}) {
  const store = useWorkspaceActions();
  const { canWrite } = useWorkspace();
  const client = store.apiClient;

  const [tab, setTab] = useState<"planner" | "summaries">("planner");

  // Sprint planner state
  const [goal, setGoal] = useState("");
  const [maxNewTasks, setMaxNewTasks] = useState(3);
  const [includeDeps, setIncludeDeps] = useState(true);
  const [proposals, setProposals] = useState<SprintProposalDto[]>([]);
  const [selectedProposalId, setSelectedProposalId] = useState<string | null>(
    activePreview?.boardId === board.id ? activePreview.proposal.id : null,
  );
  const [approvedIds, setApprovedIds] = useState<string[]>(
    activePreview?.boardId === board.id ? activePreview.approvedItemIds : [],
  );
  const [generatingPlan, setGeneratingPlan] = useState(false);
  const [applyingPlan, setApplyingPlan] = useState(false);
  const [plannerError, setPlannerError] = useState("");
  const [plannerNotice, setPlannerNotice] = useState("");

  // Summaries state
  const [summaries, setSummaries] = useState<BoardSummaryDto[]>([]);
  const [selectedSummaryId, setSelectedSummaryId] = useState<string | null>(
    null,
  );
  const [schedule, setSchedule] = useState<SummaryScheduleDto | null>(null);
  const [generatingSummary, setGeneratingSummary] = useState(false);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [summaryError, setSummaryError] = useState("");
  const [summaryNotice, setSummaryNotice] = useState("");

  useEffect(() => {
    if (!client) return;
    let cancelled = false;
    Promise.all([
      client.listSprintProposals(board.id),
      client.listBoardSummaries(board.id),
    ])
      .then(([proposalList, summaryPayload]) => {
        if (cancelled) return;
        setProposals(proposalList);
        setSummaries(summaryPayload.summaries);
        setSchedule(summaryPayload.schedule);
        if (summaryPayload.summaries.length > 0) {
          setSelectedSummaryId((prev) => prev ?? summaryPayload.summaries[0].id);
        }
        if (!selectedProposalId && proposalList.length > 0) {
          const pending =
            proposalList.find((p) => p.status === "pending") ?? proposalList[0];
          setSelectedProposalId(pending.id);
          setApprovedIds(pending.items.map((i) => i.itemId));
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setPlannerError(
          err instanceof Error
            ? err.message
            : "Could not load sprint planner data.",
        );
      });
    return () => {
      cancelled = true;
    };
  }, [client, board.id, selectedProposalId]);

  const activeProposal = useMemo(() => {
    if (selectedProposalId) {
      const match = proposals.find((p) => p.id === selectedProposalId);
      if (match) return match;
    }
    if (activePreview?.boardId === board.id) {
      return activePreview.proposal;
    }
    return proposals[0] ?? null;
  }, [proposals, selectedProposalId, activePreview, board.id]);

  const liveValidation = useMemo(() => {
    if (!activeProposal) return null;
    return validateSprintProposal(
      activeProposal.items,
      boardToPlannerSnapshot(board),
      { approvedItemIds: approvedIds, forbidDoneMoves: true },
    );
  }, [activeProposal, board, approvedIds]);

  const isStaleRevision = Boolean(
    activeProposal &&
      activeProposal.status === "pending" &&
      board.revision !== undefined &&
      board.revision !== activeProposal.baseBoardRevision,
  );

  const selectedSummary =
    summaries.find((s) => s.id === selectedSummaryId) ?? summaries[0] ?? null;

  async function handleGeneratePlan(event: FormEvent) {
    event.preventDefault();
    if (!client || !goal.trim()) return;
    setPlannerError("");
    setPlannerNotice("");
    setGeneratingPlan(true);
    try {
      const created = await client.createSprintProposal(board.id, {
        goal: goal.trim(),
        scope: {
          maxNewTasks,
          includeDependencyLinks: includeDeps,
        },
      });
      setProposals((prev) => [created, ...prev]);
      setSelectedProposalId(created.id);
      const allIds = created.items.map((i) => i.itemId);
      setApprovedIds(allIds);
      onSetPreview({
        boardId: board.id,
        proposal: created,
        approvedItemIds: allIds,
      });
      setPlannerNotice(
        `Generated proposal (${created.items.length} proposed changes at revision ${created.baseBoardRevision}).`,
      );
    } catch (err) {
      setPlannerError(
        err instanceof Error
          ? err.message
          : "Could not generate sprint proposal.",
      );
    } finally {
      setGeneratingPlan(false);
    }
  }

  function toggleItem(itemId: string) {
    setApprovedIds((prev) => {
      const next = prev.includes(itemId)
        ? prev.filter((id) => id !== itemId)
        : [...prev, itemId];
      if (activeProposal && activeProposal.status === "pending") {
        onSetPreview({
          boardId: board.id,
          proposal: activeProposal,
          approvedItemIds: next,
        });
      }
      return next;
    });
  }

  function handlePreviewOnBoard() {
    if (!activeProposal || activeProposal.status !== "pending") return;
    onSetPreview({
      boardId: board.id,
      proposal: activeProposal,
      approvedItemIds: approvedIds,
    });
    close();
  }

  async function handleApplyApproved() {
    if (!client || !activeProposal) return;
    setPlannerError("");
    setPlannerNotice("");
    setApplyingPlan(true);
    try {
      const res = await client.applySprintProposal(board.id, activeProposal.id, {
        approvedItemIds: approvedIds,
        expectedBoardRevision: activeProposal.baseBoardRevision,
      });
      store.syncBoardFromServer?.(res.board, { select: true });
      setProposals((prev) =>
        prev.map((p) => (p.id === res.proposal.id ? res.proposal : p)),
      );
      onSetPreview(null);
      complete(
        `Applied ${res.proposal.appliedItemIds.length} sprint proposal changes`,
      );
    } catch (err) {
      setPlannerError(
        err instanceof Error
          ? err.message
          : "Could not apply sprint proposal.",
      );
    } finally {
      setApplyingPlan(false);
    }
  }

  async function handleRejectProposal() {
    if (!client || !activeProposal) return;
    setPlannerError("");
    try {
      const updated = await client.rejectSprintProposal(
        board.id,
        activeProposal.id,
      );
      setProposals((prev) =>
        prev.map((p) => (p.id === updated.id ? updated : p)),
      );
      if (activePreview?.proposal.id === updated.id) {
        onSetPreview(null);
      }
      setPlannerNotice("Sprint proposal rejected.");
    } catch (err) {
      setPlannerError(
        err instanceof Error
          ? err.message
          : "Could not reject sprint proposal.",
      );
    }
  }

  async function handleGenerateSummary(kind: BoardSummaryKindDto) {
    if (!client) return;
    setSummaryError("");
    setSummaryNotice("");
    setGeneratingSummary(true);
    try {
      const created = await client.generateBoardSummary(board.id, { kind });
      setSummaries((prev) => [created, ...prev]);
      setSelectedSummaryId(created.id);
      setSummaryNotice(
        `Generated ${kind === "weekly" ? "weekly" : "stand-up"} summary at board revision ${created.boardRevision}.`,
      );
    } catch (err) {
      setSummaryError(
        err instanceof Error ? err.message : "Could not generate board summary.",
      );
    } finally {
      setGeneratingSummary(false);
    }
  }

  async function handleSaveSchedule(event: FormEvent) {
    event.preventDefault();
    if (!client || !schedule) return;
    setSummaryError("");
    setSummaryNotice("");
    setSavingSchedule(true);
    try {
      const updated = await client.updateSummarySchedule(board.id, {
        standupEnabled: schedule.standupEnabled,
        weeklyEnabled: schedule.weeklyEnabled,
        standupHourUtc: schedule.standupHourUtc,
        weeklyDayUtc: schedule.weeklyDayUtc,
        weeklyHourUtc: schedule.weeklyHourUtc,
      });
      setSchedule(updated);
      setSummaryNotice("Saved opt-in summary schedule.");
    } catch (err) {
      setSummaryError(
        err instanceof Error ? err.message : "Could not update schedule.",
      );
    } finally {
      setSavingSchedule(false);
    }
  }

  if (!client) {
    return (
      <p className="hint">
        Sprint planning and automated summaries are available when signed in to
        the server API.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="tabs" role="tablist" aria-label="Sprint planner views">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "planner"}
          className={tab === "planner" ? "tab active" : "tab"}
          onClick={() => setTab("planner")}
        >
          Sprint planner
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "summaries"}
          className={tab === "summaries" ? "tab active" : "tab"}
          onClick={() => setTab("summaries")}
        >
          Summaries ({summaries.length})
        </button>
      </div>

      {tab === "planner" ? (
        <div className="flex flex-col gap-3">
          {canWrite && (
            <form className="flex flex-col gap-3" onSubmit={handleGeneratePlan}>
              <label>
                Sprint goal
                <input
                  type="text"
                  value={goal}
                  onChange={(e) => setGoal(e.target.value)}
                  placeholder="e.g. Ship UK filing timeline & billing webhook validation"
                  required
                />
              </label>
              <div className="row">
                <label>
                  Max new tasks
                  <select
                    value={maxNewTasks}
                    onChange={(e) => setMaxNewTasks(Number(e.target.value))}
                  >
                    <option value={0}>0 (reorganize existing only)</option>
                    <option value={1}>1 task</option>
                    <option value={2}>2 tasks</option>
                    <option value={3}>3 tasks</option>
                  </select>
                </label>
                <label className="filter-checkbox">
                  <input
                    type="checkbox"
                    checked={includeDeps}
                    onChange={(e) => setIncludeDeps(e.target.checked)}
                  />
                  Link task dependencies
                </label>
              </div>
              <button
                type="submit"
                className="primary"
                disabled={generatingPlan || !goal.trim()}
              >
                {generatingPlan
                  ? "Generating sprint proposal…"
                  : "Generate sprint plan"}
              </button>
            </form>
          )}

          {plannerError && <p role="alert">{plannerError}</p>}
          {plannerNotice && <p className="hint">{plannerNotice}</p>}

          {activeProposal ? (
            <div className="proposal-card">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="m-0 text-[0.98rem]">{activeProposal.goal}</h3>
                  <small className="hint">
                    Base rev {activeProposal.baseBoardRevision} · Status:{" "}
                    <strong>{activeProposal.status}</strong> · Expires{" "}
                    {new Date(activeProposal.expiresAt).toLocaleString()}
                  </small>
                </div>
                {activeProposal.status === "pending" && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={handlePreviewOnBoard}
                  >
                    Preview on board
                  </button>
                )}
              </div>

              {isStaleRevision && (
                <p role="alert" className="validation-alert">
                  Board revision changed (proposal base rev{" "}
                  {activeProposal.baseBoardRevision}, current rev{" "}
                  {board.revision}). Applying this stale proposal will be
                  rejected; generate a fresh proposal.
                </p>
              )}

              {liveValidation && !liveValidation.valid && (
                <div role="alert" className="validation-alert">
                  <strong>Validation blocked apply:</strong>
                  <ul>
                    {liveValidation.errors.map((err, idx) => (
                      <li key={idx}>{err}</li>
                    ))}
                  </ul>
                </div>
              )}

              {liveValidation?.valid &&
                liveValidation.topologicalOrder.length > 0 && (
                  <p className="hint">
                    Topological order verified ({liveValidation.topologicalOrder.length}{" "}
                    acyclic nodes).
                  </p>
                )}

              <ul className="detail-list">
                {activeProposal.items.map((item) => {
                  const checked = approvedIds.includes(item.itemId);
                  return (
                    <li
                      key={item.itemId}
                      className={
                        checked ? "proposal-item" : "proposal-item opacity-55"
                      }
                    >
                      <label className="flex cursor-pointer items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={activeProposal.status !== "pending" || !canWrite}
                          onChange={() => toggleItem(item.itemId)}
                        />
                        <div>
                          <strong>{item.summary}</strong>
                          <div className="my-0.5 mx-0 text-[0.86rem] text-accent">
                            {renderDiffLine(item)}
                          </div>
                          <small className="hint">{item.rationale}</small>
                        </div>
                      </label>
                    </li>
                  );
                })}
              </ul>

              {activeProposal.status === "pending" && canWrite && (
                <div className="row">
                  <button
                    type="button"
                    className="primary"
                    disabled={
                      applyingPlan ||
                      approvedIds.length === 0 ||
                      !liveValidation?.valid
                    }
                    onClick={() => void handleApplyApproved()}
                  >
                    {applyingPlan
                      ? "Applying…"
                      : `Apply approved (${approvedIds.length})`}
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => void handleRejectProposal()}
                  >
                    Reject proposal
                  </button>
                </div>
              )}
            </div>
          ) : (
            <p className="hint">
              No sprint proposals yet. Enter a sprint goal above to generate a
              revisioned, dependency-validated proposal.
            </p>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="row">
            <button
              type="button"
              className="primary"
              disabled={generatingSummary}
              onClick={() => void handleGenerateSummary("standup")}
            >
              {generatingSummary ? "Computing…" : "Generate stand-up (24h)"}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={generatingSummary}
              onClick={() => void handleGenerateSummary("weekly")}
            >
              Generate weekly (7d)
            </button>
          </div>

          {summaryError && <p role="alert">{summaryError}</p>}
          {summaryNotice && <p className="hint">{summaryNotice}</p>}

          {selectedSummary ? (
            <div className="summary-card">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <strong>
                  {selectedSummary.kind === "weekly"
                    ? "Weekly digest"
                    : "Daily stand-up"}{" "}
                  · rev {selectedSummary.boardRevision}
                </strong>
                <small className="hint">
                  {selectedSummary.trigger} ·{" "}
                  {new Date(selectedSummary.createdAt).toLocaleString()}
                </small>
              </div>

              <div className="grid grid-cols-[repeat(auto-fit,minmax(110px,1fr))] gap-2">
                <div className="metric-box">
                  <span>Total</span>
                  <strong>{selectedSummary.metrics.totalTasks}</strong>
                </div>
                <div className="metric-box">
                  <span>Completed</span>
                  <strong>{selectedSummary.metrics.completedInPeriod}</strong>
                </div>
                <div className="metric-box">
                  <span>In progress</span>
                  <strong>{selectedSummary.metrics.inProgressCount}</strong>
                </div>
                <div className="metric-box">
                  <span>In review</span>
                  <strong>{selectedSummary.metrics.inReviewCount}</strong>
                </div>
                <div className="metric-box">
                  <span>Blocked</span>
                  <strong>{selectedSummary.metrics.blockedCount}</strong>
                </div>
                <div className="metric-box">
                  <span>Human / Agent</span>
                  <strong>
                    {selectedSummary.metrics.humanActivityCount} /{" "}
                    {selectedSummary.metrics.agentActivityCount}
                  </strong>
                </div>
              </div>

              <p className="ask-answer m-0 text-[0.94rem] whitespace-pre-wrap">{selectedSummary.narrative}</p>

              {selectedSummary.metrics.stateDurations.length > 0 && (
                <div className="citation-section">
                  <h3>Deterministic time in state</h3>
                  <ul className="detail-list">
                    {selectedSummary.metrics.stateDurations.map((d) => (
                      <li key={d.category} className="citation-card">
                        <span>
                          <strong>{d.category.replace("_", " ")}</strong>:{" "}
                          {d.taskCount} {d.taskCount === 1 ? "task" : "tasks"} ·
                          avg {d.avgHoursInState}h · max {d.maxHoursInState}h
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {selectedSummary.citations.length > 0 && (
                <div className="citation-section">
                  <h3>Linked cards</h3>
                  <ul className="detail-list">
                    {selectedSummary.citations.map((cite) => (
                      <li key={cite.id} className="citation-card">
                        <button
                          type="button"
                          className="citation-link"
                          onClick={() =>
                            open({ type: "view-task", id: cite.taskId })
                          }
                        >
                          {cite.taskKey} · {cite.title} ({cite.columnName})
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <p className="hint">
              No summaries generated yet. Click a button above to compute
              deterministic stand-up or weekly metrics from PostgreSQL.
            </p>
          )}

          {canWrite && schedule && (
            <form className="schedule-form gap-3" onSubmit={handleSaveSchedule}>
              <h3 className="m-0 text-[0.98rem]">Opt-in scheduled summaries</h3>
              <label className="filter-checkbox">
                <input
                  type="checkbox"
                  checked={schedule.standupEnabled}
                  onChange={(e) =>
                    setSchedule({
                      ...schedule,
                      standupEnabled: e.target.checked,
                    })
                  }
                />
                Enable daily stand-up digest (UTC hour {schedule.standupHourUtc}:00)
              </label>
              <label className="filter-checkbox">
                <input
                  type="checkbox"
                  checked={schedule.weeklyEnabled}
                  onChange={(e) =>
                    setSchedule({
                      ...schedule,
                      weeklyEnabled: e.target.checked,
                    })
                  }
                />
                Enable weekly digest (UTC day {schedule.weeklyDayUtc}, hour{" "}
                {schedule.weeklyHourUtc}:00)
              </label>
              <button
                type="submit"
                className="secondary"
                disabled={savingSchedule}
              >
                {savingSchedule ? "Saving…" : "Save schedule"}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
