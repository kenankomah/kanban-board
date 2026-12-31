import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { BoardGitHubIntegrationResponse } from "../../shared/contracts";
import type { Board } from "./model";
import { useWorkspace, useWorkspaceActions } from "./WorkspaceProvider";

export function GitHubIntegrationPanel({ board }: { board: Board }) {
  const store = useWorkspaceActions();
  const { canWrite } = useWorkspace();

  const [integration, setIntegration] =
    useState<BoardGitHubIntegrationResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);

  // Form fields
  const [installationId, setInstallationId] = useState("1001");
  const [repositoryId, setRepositoryId] = useState("");
  const [owner, setOwner] = useState("");
  const [repo, setRepo] = useState("");
  const [autoMoveToReview, setAutoMoveToReview] = useState(true);
  const [summarizeDiffs, setSummarizeDiffs] = useState(true);
  const [customWebhookSecret, setCustomWebhookSecret] = useState("");

  const applyIntegrationData = useCallback(
    (data: BoardGitHubIntegrationResponse) => {
      setIntegration(data);
      if (data.link) {
        setInstallationId(data.link.installationId);
        setRepositoryId(data.link.repositoryId);
        setOwner(data.link.owner);
        setRepo(data.link.repo);
        setAutoMoveToReview(data.link.autoMoveToReview);
        setSummarizeDiffs(data.link.summarizeDiffs);
      }
    },
    [],
  );

  const refreshIntegration = useCallback(async () => {
    if (!store.apiClient) return;
    setLoading(true);
    setError("");
    try {
      const data = await store.apiClient.getBoardGitHubIntegration(board.id);
      applyIntegrationData(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not load GitHub integration settings.",
      );
    } finally {
      setLoading(false);
    }
  }, [applyIntegrationData, board.id, store.apiClient]);

  useEffect(() => {
    if (!store.apiClient) return;
    let active = true;
    store.apiClient
      .getBoardGitHubIntegration(board.id)
      .then((data) => {
        if (!active) return;
        applyIntegrationData(data);
        setError("");
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Could not load GitHub integration settings.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applyIntegrationData, board.id, store.apiClient]);

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (!store.apiClient) return;
    setSaving(true);
    setError("");
    setNotice("");
    setCreatedSecret(null);

    try {
      const response = await store.apiClient.upsertBoardGitHubRepoLink(
        board.id,
        {
          installationId: installationId.trim(),
          repositoryId: repositoryId.trim(),
          owner: owner.trim(),
          repo: repo.trim(),
          autoMoveToReview,
          summarizeDiffs,
          ...(customWebhookSecret.trim()
            ? { webhookSecret: customWebhookSecret.trim() }
            : {}),
        },
      );
      setCreatedSecret(response.webhookSecret ?? null);
      setCustomWebhookSecret("");
      setNotice(
        response.webhookSecret
          ? `Linked ${response.link.fullName} to "${board.name}". Configure your GitHub App webhook with the secret below.`
          : `Updated GitHub repository link for ${response.link.fullName}.`,
      );
      await refreshIntegration();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not save GitHub repository link.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDisconnect() {
    if (!store.apiClient) return;
    setSaving(true);
    setError("");
    setNotice("");
    setCreatedSecret(null);
    try {
      await store.apiClient.deleteBoardGitHubRepoLink(board.id);
      setNotice("Disconnected GitHub repository from this board.");
      await refreshIntegration();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not disconnect GitHub repository.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleProcessQueuedJobs() {
    if (!store.apiClient) return;
    setProcessing(true);
    setError("");
    setNotice("");
    try {
      const processed = await store.apiClient.processBoardGitHubDiffJobs(
        board.id,
      );
      setNotice(
        `Processed ${processed.length} queued diff ${processed.length === 1 ? "job" : "jobs"}.`,
      );
      await refreshIntegration();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not process queued diff jobs.",
      );
    } finally {
      setProcessing(false);
    }
  }

  if (loading && !integration) {
    return <p className="summary">Loading GitHub App integration…</p>;
  }

  const webhookUrl = `${store.apiClient?.getBaseUrl() ?? ""}${integration?.webhookPath ?? "/webhooks/github"}`;

  return (
    <div className="flex flex-col gap-3">
      <p className="summary">
        Connect one GitHub repository to <strong>{board.name}</strong> (task key
        prefix <code>{board.keyPrefix ?? "KEY"}</code>). Mention keys like{" "}
        <code>{board.keyPrefix ?? "KEY"}-1</code> in PR titles, branches,
        commits, or checks to link them automatically.
      </p>

      <div className="github-meta-box">
        <p className="summary">
          <strong>Webhook endpoint:</strong> <code>{webhookUrl}</code>
        </p>
        <p className="summary">
          All deliveries verify raw-body <code>X-Hub-Signature-256</code> HMAC
          signatures and deduplicate by <code>X-GitHub-Delivery</code>.{" "}
          <strong>Done stays human-controlled</strong> — merged PRs post an
          audit comment and never auto-complete tasks.
        </p>
      </div>

      {createdSecret && (
        <div className="github-secret-box border-accent" role="status">
          <p>
            <strong>One-time webhook secret (save now):</strong>
          </p>
          <code
            className="mt-1 block text-[0.85rem] break-all"
            data-testid="github-webhook-secret"
          >
            {createdSecret}
          </code>
        </div>
      )}

      {notice && (
        <p className="summary" role="status">
          {notice}
        </p>
      )}
      {error && <p role="alert">{error}</p>}

      {canWrite ? (
        <form className="flex flex-col gap-3" onSubmit={handleSave}>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-2.5">
            <label>
              Repository owner
              <input
                type="text"
                required
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                placeholder="acme"
              />
            </label>
            <label>
              Repository name
              <input
                type="text"
                required
                value={repo}
                onChange={(e) => setRepo(e.target.value)}
                placeholder="web-app"
              />
            </label>
          </div>

          <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-2.5">
            <label>
              GitHub repository ID
              <input
                type="text"
                required
                value={repositoryId}
                onChange={(e) => setRepositoryId(e.target.value)}
                placeholder="987654321"
              />
            </label>
            <label>
              App installation ID
              <input
                type="text"
                required
                value={installationId}
                onChange={(e) => setInstallationId(e.target.value)}
                placeholder="1001"
              />
            </label>
          </div>

          <label>
            Custom webhook secret (optional, min 12 chars)
            <input
              type="password"
              value={customWebhookSecret}
              onChange={(e) => setCustomWebhookSecret(e.target.value)}
              placeholder="Leave blank to keep or auto-generate"
            />
          </label>

          <label className="check">
            <input
              type="checkbox"
              checked={autoMoveToReview}
              onChange={(e) => setAutoMoveToReview(e.target.checked)}
            />
            <span>
              Auto-move tasks to Review when a ready PR opens (Done stays
              human-controlled)
            </span>
          </label>

          <label className="check">
            <input
              type="checkbox"
              checked={summarizeDiffs}
              onChange={(e) => setSummarizeDiffs(e.target.checked)}
            />
            <span>
              Summarize PR diffs asynchronously against acceptance criteria
            </span>
          </label>

          <div className="row">
            <button type="submit" className="primary" disabled={saving}>
              {saving
                ? "Saving…"
                : integration?.link
                  ? "Update GitHub repository"
                  : "Link GitHub repository"}
            </button>
            {integration?.link && (
              <button
                type="button"
                className="danger"
                disabled={saving}
                onClick={() => void handleDisconnect()}
              >
                Disconnect
              </button>
            )}
          </div>
        </form>
      ) : integration?.link ? (
        <div className="github-meta-box">
          <p>
            <strong>Linked repo:</strong>{" "}
            <code>{integration.link.fullName}</code> (repo{" "}
            <code>{integration.link.repositoryId}</code>, installation{" "}
            <code>{integration.link.installationId}</code>)
          </p>
        </div>
      ) : (
        <p className="summary">
          No GitHub repository linked to this board yet.
        </p>
      )}

      {integration && integration.diffJobs.length > 0 && (
        <section
          className="task-meta-section"
          aria-label="Recent PR diff summary jobs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3>Async diff summary jobs ({integration.diffJobs.length})</h3>
            {canWrite &&
              integration.diffJobs.some((j) => j.status === "queued") && (
                <button
                  type="button"
                  className="secondary"
                  disabled={processing}
                  onClick={() => void handleProcessQueuedJobs()}
                >
                  {processing ? "Processing…" : "Process queued"}
                </button>
              )}
          </div>
          <ul className="detail-list">
            {integration.diffJobs.map((job) => (
              <li key={job.id} className="github-link-item">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>PR #{job.prNumber}</strong>{" "}
                    <code>{job.commitSha.slice(0, 7)}</code>
                  </span>
                  <span className="badge">{job.status}</span>
                </div>
                {job.summary && <p className="summary">{job.summary}</p>}
                {job.omittedFiles.length > 0 && (
                  <p className="github-omitted-note mx-0 mt-1 mb-0 text-[0.8rem] text-muted">
                    Omitted {job.omittedFiles.length}{" "}
                    {job.omittedFiles.length === 1 ? "file" : "files"}:{" "}
                    {job.omittedFiles.join(", ")}
                    {job.omissionReason ? ` — ${job.omissionReason}` : ""}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {integration && integration.deliveries.length > 0 && (
        <section
          className="task-meta-section"
          aria-label="Recent GitHub webhook deliveries"
        >
          <h3>Recent webhook deliveries ({integration.deliveries.length})</h3>
          <ul className="detail-list">
            {integration.deliveries.map((delivery) => (
              <li key={delivery.id} className="github-link-item">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>{delivery.eventName}</strong>{" "}
                    <code>{delivery.deliveryId.slice(0, 12)}</code>
                  </span>
                  <span className="badge">{delivery.status}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
