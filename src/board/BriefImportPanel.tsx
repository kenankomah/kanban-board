"use client";
import { useMemo, useState, type ChangeEvent } from "react";
import {
  computeBriefCoverage,
  MAX_BRIEF_MARKDOWN_CHARS,
  validateBriefDraft,
} from "../../shared/brief-validation";
import {
  deriveKeyPrefix,
  isValidKeyPrefix,
  MAX_BOARD_KEY_PREFIX_LENGTH,
  normalizeKeyPrefix,
  resolveUniqueKeyPrefix,
  type BriefProposalResponse,
  type DraftTaskProposal,
  type WorkflowCategory,
} from "../../shared/contracts";
import { useWorkspace, useWorkspaceActions } from "./WorkspaceProvider";

const workflowOptions: Array<{ value: WorkflowCategory; label: string }> = [
  { value: "backlog", label: "Backlog" },
  { value: "todo", label: "Todo" },
  { value: "in_progress", label: "Doing" },
  { value: "review", label: "Review" },
  { value: "done", label: "Done" },
];

export function BriefImportPanel({
  done,
  close,
}: {
  done: (boardName: string) => void;
  close: () => void;
}) {
  const store = useWorkspaceActions();
  const { auth, boards } = useWorkspace();

  const [markdown, setMarkdown] = useState("");
  const [boardNameOverride, setBoardNameOverride] = useState("");
  const [fileName, setFileName] = useState("");
  const [generating, setGenerating] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState("");

  const [proposal, setProposal] = useState<BriefProposalResponse | null>(null);
  const [draftBoardName, setDraftBoardName] = useState("");
  const [draftCustomPrefix, setDraftCustomPrefix] = useState("");
  const [draftTasks, setDraftTasks] = useState<DraftTaskProposal[]>([]);
  const [idempotencyKey, setIdempotencyKey] = useState("");

  const existingPrefixes = useMemo(
    () =>
      new Set(
        boards.map((b) =>
          normalizeKeyPrefix(b.keyPrefix ?? deriveKeyPrefix(b.name)),
        ),
      ),
    [boards],
  );
  const normalizedDraftPrefix = draftCustomPrefix.trim()
    ? normalizeKeyPrefix(draftCustomPrefix)
    : "";
  const suggestedDraftPrefix = draftBoardName.trim()
    ? resolveUniqueKeyPrefix(deriveKeyPrefix(draftBoardName), existingPrefixes)
    : "";
  let draftPrefixError = "";
  if (normalizedDraftPrefix) {
    if (!isValidKeyPrefix(normalizedDraftPrefix)) {
      draftPrefixError = `Use 1–${MAX_BOARD_KEY_PREFIX_LENGTH} letters or numbers (A–Z, 0–9).`;
    } else if (existingPrefixes.has(normalizedDraftPrefix)) {
      draftPrefixError = `Prefix "${normalizedDraftPrefix}" is already used in this workspace.`;
    }
  }

  const liveValidation = useMemo(() => {
    if (!proposal) return null;
    return validateBriefDraft(draftTasks, proposal.sections);
  }, [draftTasks, proposal]);

  const liveCoverage = useMemo(() => {
    if (!proposal) return null;
    return computeBriefCoverage(draftTasks, proposal.sections);
  }, [draftTasks, proposal]);

  async function handleFileUpload(event: ChangeEvent<HTMLInputElement>) {
    setError("");
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_BRIEF_MARKDOWN_CHARS) {
      setError(
        `File "${file.name}" exceeds the ${(MAX_BRIEF_MARKDOWN_CHARS / 1000).toFixed(0)} KB size limit.`,
      );
      event.target.value = "";
      return;
    }
    try {
      const text = await file.text();
      if (text.length > MAX_BRIEF_MARKDOWN_CHARS) {
        setError(
          `Brief content exceeds ${MAX_BRIEF_MARKDOWN_CHARS.toLocaleString()} characters.`,
        );
        return;
      }
      setMarkdown(text);
      setFileName(file.name);
    } catch {
      setError("Could not read the selected Markdown file.");
    }
  }

  async function generateProposal() {
    if (!store.apiClient) return;
    const trimmed = markdown.trim();
    if (trimmed.length < 10) {
      setError("Paste or upload a Markdown brief (at least 10 characters).");
      return;
    }
    if (trimmed.length > MAX_BRIEF_MARKDOWN_CHARS) {
      setError(
        `Brief exceeds maximum size of ${MAX_BRIEF_MARKDOWN_CHARS.toLocaleString()} characters.`,
      );
      return;
    }

    setError("");
    setGenerating(true);
    try {
      const result = await store.apiClient.proposeBoardFromBrief({
        workspaceId: auth?.activeWorkspaceId ?? undefined,
        boardName: boardNameOverride.trim() || undefined,
        markdown: trimmed,
      });
      setProposal(result);
      setDraftBoardName(result.boardName);
      setDraftCustomPrefix("");
      setDraftTasks(result.tasks);
      setIdempotencyKey(
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? `brief-${crypto.randomUUID()}`
          : `brief-${Date.now()}`,
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not generate a board proposal from this brief.",
      );
    } finally {
      setGenerating(false);
    }
  }

  function updateDraftTask(
    draftId: string,
    updater: (task: DraftTaskProposal) => DraftTaskProposal,
  ) {
    setDraftTasks((prev) =>
      prev.map((task) => (task.draftId === draftId ? updater(task) : task)),
    );
  }

  function removeDraftTask(draftId: string) {
    setDraftTasks((prev) => prev.filter((task) => task.draftId !== draftId));
  }

  function removeDependency(draftId: string, depId: string) {
    updateDraftTask(draftId, (task) => ({
      ...task,
      dependsOn: task.dependsOn.filter((id) => id !== depId),
    }));
  }

  function addDependency(draftId: string, depId: string) {
    if (!depId) return;
    updateDraftTask(draftId, (task) => ({
      ...task,
      dependsOn: task.dependsOn.includes(depId)
        ? task.dependsOn
        : [...task.dependsOn, depId],
    }));
  }

  async function commitBoard() {
    if (!store.apiClient || !proposal || !liveValidation?.valid || draftPrefixError) return;
    if (draftTasks.length === 0) {
      setError("Keep at least one draft card to create a board.");
      return;
    }
    setError("");
    setCommitting(true);
    try {
      const committed = await store.apiClient.commitBriefBoard({
        workspaceId: auth?.activeWorkspaceId ?? undefined,
        idempotencyKey,
        boardName: draftBoardName.trim() || proposal.boardName,
        ...(normalizedDraftPrefix ? { keyPrefix: normalizedDraftPrefix } : {}),
        columns: proposal.columns,
        sections: proposal.sections,
        tasks: draftTasks,
      });
      // Index the source Markdown brief into project memory (best-effort)
      if (!committed.duplicate && markdown.trim()) {
        await store.apiClient
          .createBoardDocument(committed.board.id, {
            title: `${committed.board.name} — Source Brief`,
            content: markdown.trim(),
            sourceType: "brief",
            visibility: "board",
          })
          .catch(() => undefined);
      }
      store.syncBoardFromServer?.(committed.board, { select: true });
      done(committed.board.name);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not commit the draft board.",
      );
    } finally {
      setCommitting(false);
    }
  }

  if (!proposal) {
    return (
      <div className="flex flex-col gap-2.5">
        <p className="summary">
          Paste a Markdown specification or upload a <code>.md</code> file (max{" "}
          {(MAX_BRIEF_MARKDOWN_CHARS / 1000).toFixed(0)} KB). Headings become
          stable source references for the generated cards and dependency graph.
        </p>

        <label>
          Board name (optional — defaults to first H1 heading)
          <input
            type="text"
            value={boardNameOverride}
            onChange={(e) => setBoardNameOverride(e.target.value)}
            placeholder="e.g. CompanyLens"
          />
        </label>

        <label>
          Upload Markdown file
          <input
            type="file"
            accept=".md,.markdown,.txt,text/markdown,text/plain"
            onChange={(e) => void handleFileUpload(e)}
          />
          {fileName && <small className="block text-[0.8rem] opacity-75">Loaded: {fileName}</small>}
        </label>

        <label>
          Markdown brief ({markdown.length.toLocaleString()} /{" "}
          {MAX_BRIEF_MARKDOWN_CHARS.toLocaleString()} chars)
          <textarea
            rows={10}
            value={markdown}
            onChange={(e) => setMarkdown(e.target.value)}
            placeholder={"# Project Name\n\n## Core feature\nDescribe requirements and ordering constraints..."}
          />
        </label>

        {error && <p role="alert">{error}</p>}

        <div className="row">
          <button type="button" className="secondary" onClick={close}>
            Cancel
          </button>
          <button
            type="button"
            className="primary"
            disabled={generating || markdown.trim().length < 10}
            onClick={() => void generateProposal()}
          >
            {generating ? "Generating draft…" : "Generate draft board"}
          </button>
        </div>
      </div>
    );
  }

  const allDraftIds = draftTasks.map((t) => t.draftId);
  const validDraftIdSet = new Set(allDraftIds);

  return (
    <div className="flex flex-col gap-2.5">
      <label>
        Board name
        <input
          type="text"
          value={draftBoardName}
          onChange={(e) => setDraftBoardName(e.target.value)}
        />
      </label>

      <label>
        Task key prefix (optional)
        <input
          type="text"
          maxLength={MAX_BOARD_KEY_PREFIX_LENGTH}
          aria-invalid={draftPrefixError ? true : undefined}
          aria-describedby={
            draftPrefixError ? "brief-prefix-error" : "brief-prefix-hint"
          }
          value={draftCustomPrefix}
          onChange={(e) => setDraftCustomPrefix(e.target.value.toUpperCase())}
          placeholder={suggestedDraftPrefix || "e.g. CL"}
        />
        {draftPrefixError ? (
          <p id="brief-prefix-error" className="text-field-error" role="alert">
            {draftPrefixError}
          </p>
        ) : (
          <small id="brief-prefix-hint" className="block text-[0.8rem] text-muted">
            {normalizedDraftPrefix
              ? `Tasks will be keyed as ${normalizedDraftPrefix}-1, ${normalizedDraftPrefix}-2, …`
              : suggestedDraftPrefix
                ? `Leave blank to auto-assign ${suggestedDraftPrefix} (tasks: ${suggestedDraftPrefix}-1, …)`
                : "Unique per workspace (letters and numbers, max 12 chars)."}
          </small>
        )}
      </label>

      {liveCoverage && (
        <div className="flex flex-wrap gap-1.5 rounded-lg border border-solid border-line px-2.5 py-2 text-[0.88rem]" aria-label="Brief coverage summary">
          <span>
            <strong>
              {liveCoverage.coveredSectionIds.length}/
              {liveCoverage.totalSections}
            </strong>{" "}
            sections covered ({Math.round(liveCoverage.coverageRatio * 100)}%)
          </span>
          <span>· {liveCoverage.totalDraftTasks} tasks</span>
          <span>· {liveCoverage.inferredTaskCount} inferred</span>
          <span>· {liveCoverage.duplicateFlagCount} duplicates</span>
          <small className="block text-[0.8rem] opacity-75">
            {proposal.usage.provider} · {proposal.usage.model} ·{" "}
            {proposal.usage.latencyMs}ms ·{" "}
            {proposal.usage.inputTokens + proposal.usage.outputTokens} tokens ·
            ${proposal.usage.estimatedCostUsd.toFixed(4)}
          </small>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5" aria-label="Parsed brief sections">
        {proposal.sections.map((section) => {
          const isCovered = liveCoverage?.coveredSectionIds.includes(
            section.sourceId,
          );
          return (
            <span
              key={section.sourceId}
              className={isCovered ? "badge badge-ok" : "badge badge-warn"}
              title={section.heading}
            >
              {section.sourceId}
            </span>
          );
        })}
      </div>

      {liveValidation && !liveValidation.valid && (
        <div className="validation-alert" role="alert">
          <strong>Resolve validation issues before creating the board:</strong>
          <ul>
            {liveValidation.issues.map((issue, idx) => (
              <li key={`${issue.code}-${issue.draftId}-${idx}`}>
                {issue.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex max-h-90 flex-col gap-3 overflow-auto pr-1">
        {draftTasks.map((task) => {
          const availableDeps = draftTasks.filter(
            (other) =>
              other.draftId !== task.draftId &&
              !task.dependsOn.includes(other.draftId),
          );
          return (
            <article className="flex flex-col gap-2 rounded-panel border border-solid border-line p-3" key={task.draftId}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="badge">{task.draftId}</span>
                  {task.sourceIds.map((src) => (
                    <span className="badge badge-ok" key={src}>
                      {src}
                    </span>
                  ))}
                  {task.inferred && (
                    <span className="badge badge-inferred">Inferred</span>
                  )}
                  {task.possibleDuplicateOf && (
                    <span className="badge badge-warn">
                      Possible duplicate of {task.possibleDuplicateOf}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="danger min-h-8 px-2.5 py-1 text-[0.82rem]"
                  aria-label={`Remove draft card ${task.title}`}
                  onClick={() => removeDraftTask(task.draftId)}
                >
                  Remove card
                </button>
              </div>

              <label>
                Title
                <input
                  type="text"
                  value={task.title}
                  onChange={(e) =>
                    updateDraftTask(task.draftId, (t) => ({
                      ...t,
                      title: e.target.value,
                    }))
                  }
                />
              </label>

              <label>
                Column
                <select
                  value={task.columnCategory}
                  onChange={(e) =>
                    updateDraftTask(task.draftId, (t) => ({
                      ...t,
                      columnCategory: e.target.value as WorkflowCategory,
                    }))
                  }
                >
                  {workflowOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Description
                <textarea
                  rows={2}
                  value={task.description}
                  onChange={(e) =>
                    updateDraftTask(task.draftId, (t) => ({
                      ...t,
                      description: e.target.value,
                    }))
                  }
                />
              </label>

              <div className="flex flex-wrap items-center gap-1.5">
                <span>Dependencies:</span>
                {task.dependsOn.length === 0 ? (
                  <small className="block text-[0.8rem] opacity-75">None</small>
                ) : (
                  task.dependsOn.map((depId) => {
                    const missing = !validDraftIdSet.has(depId);
                    return (
                      <span
                        key={depId}
                        className={missing ? "badge badge-error" : "badge"}
                      >
                        {depId}
                        {missing ? " (missing)" : ""}
                        <button
                          type="button"
                          className="min-h-5 px-1 py-0 text-[0.85rem]"
                          aria-label={`Remove dependency ${depId} from ${task.draftId}`}
                          onClick={() => removeDependency(task.draftId, depId)}
                        >
                          ×
                        </button>
                      </span>
                    );
                  })
                )}
                {availableDeps.length > 0 && (
                  <select
                    aria-label={`Add dependency for ${task.draftId}`}
                    value=""
                    onChange={(e) =>
                      addDependency(task.draftId, e.target.value)
                    }
                  >
                    <option value="">+ Add dependency…</option>
                    {availableDeps.map((other) => (
                      <option key={other.draftId} value={other.draftId}>
                        {other.draftId}: {other.title}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {task.subtasks.length > 0 && (
                <small className="block text-[0.8rem] opacity-75">
                  Subtasks ({task.subtasks.length}):{" "}
                  {task.subtasks.map((s) => s.title).join(" · ")}
                </small>
              )}

              {task.acceptanceCriteria.length > 0 && (
                <small className="block text-[0.8rem] opacity-75">
                  Acceptance criteria ({task.acceptanceCriteria.length}):{" "}
                  {task.acceptanceCriteria.join(" · ")}
                </small>
              )}
            </article>
          );
        })}
      </div>

      {error && <p role="alert">{error}</p>}

      <div className="row">
        <button
          type="button"
          className="secondary"
          disabled={committing}
          onClick={() => {
            setProposal(null);
            setError("");
          }}
        >
          Back to brief
        </button>
        <button
          type="button"
          className="primary"
          disabled={
            committing ||
            draftTasks.length === 0 ||
            !liveValidation?.valid ||
            !draftBoardName.trim() ||
            Boolean(draftPrefixError)
          }
          onClick={() => void commitBoard()}
        >
          {committing
            ? "Creating board…"
            : `Create board (${draftTasks.length} ${draftTasks.length === 1 ? "task" : "tasks"})`}
        </button>
      </div>
    </div>
  );
}
