"use client";
import {
  useCallback,
  useEffect,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import type {
  AskBoardResponse,
  DocumentDto,
  DocumentSourceTypeDto,
  DocumentVisibilityDto,
} from "../../shared/contracts";
import { useWorkspace, useWorkspaceActions } from "./WorkspaceProvider";
import type { Board } from "./model";
import type { Open } from "./useBoardDialog";

const MAX_DOC_CHARS = 100_000;

const SUGGESTED_QUESTIONS = [
  "How many tasks are in each column?",
  "What tasks are currently blocked?",
  "Why did we choose PostgreSQL?",
];

export function AskBoardPanel({ board, open }: { board: Board; open: Open }) {
  const store = useWorkspaceActions();
  const { canWrite } = useWorkspace();
  const client = store.apiClient;

  const [tab, setTab] = useState<"ask" | "docs">("ask");
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState("");
  const [response, setResponse] = useState<AskBoardResponse | null>(null);

  const [docs, setDocs] = useState<DocumentDto[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(() => Boolean(client));
  const [docsError, setDocsError] = useState("");
  const [docsNotice, setDocsNotice] = useState("");
  const [highlightedDocId, setHighlightedDocId] = useState<string | null>(null);
  const [editingDocId, setEditingDocId] = useState<string | null>(null);

  const [docTitle, setDocTitle] = useState("");
  const [docContent, setDocContent] = useState("");
  const [docSourceType, setDocSourceType] =
    useState<DocumentSourceTypeDto>("markdown");
  const [docVisibility, setDocVisibility] =
    useState<DocumentVisibilityDto>("board");
  const [savingDoc, setSavingDoc] = useState(false);

  const loadDocuments = useCallback(() => {
    if (!client) return;
    setLoadingDocs(true);
    client
      .listBoardDocuments(board.id)
      .then((list) => {
        setDocs(list);
        setDocsError("");
      })
      .catch((err) => {
        setDocsError(
          err instanceof Error
            ? err.message
            : "Could not load project documents.",
        );
      })
      .finally(() => {
        setLoadingDocs(false);
      });
  }, [client, board.id]);

  useEffect(() => {
    if (!client) return;
    let cancelled = false;
    client
      .listBoardDocuments(board.id)
      .then((list) => {
        if (cancelled) return;
        setDocs(list);
        setDocsError("");
      })
      .catch((err) => {
        if (cancelled) return;
        setDocsError(
          err instanceof Error
            ? err.message
            : "Could not load project documents.",
        );
      })
      .finally(() => {
        if (cancelled) return;
        setLoadingDocs(false);
      });
    return () => {
      cancelled = true;
    };
  }, [client, board.id]);

  async function submitQuestion(text: string) {
    if (!client || !text.trim()) return;
    setAskError("");
    setAsking(true);
    try {
      const res = await client.askBoard(board.id, {
        question: text.trim(),
        limit: 4,
      });
      setResponse(res);
    } catch (err) {
      setAskError(
        err instanceof Error
          ? err.message
          : "Could not answer this board question.",
      );
    } finally {
      setAsking(false);
    }
  }

  function handleAskSubmit(event: FormEvent) {
    event.preventDefault();
    void submitQuestion(question);
  }

  async function handleFileUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    if (text.length > MAX_DOC_CHARS) {
      setDocsError("Document exceeds the 100 KB limit.");
      return;
    }
    setDocsError("");
    setDocContent(text);
    if (!docTitle.trim()) {
      setDocTitle(file.name.replace(/\.(md|markdown|txt)$/i, ""));
    }
  }

  async function handleSaveDocument(event: FormEvent) {
    event.preventDefault();
    if (!client || !docTitle.trim() || !docContent.trim()) return;
    setDocsError("");
    setDocsNotice("");
    setSavingDoc(true);
    try {
      if (editingDocId) {
        const res = await client.updateDocument(editingDocId, {
          title: docTitle.trim(),
          content: docContent,
          sourceType: docSourceType,
          visibility: docVisibility,
        });
        setDocsNotice(
          res.unchanged
            ? `"${res.document.title}" is already up to date (v${res.document.version}, ${res.reusedChunks} chunks reused).`
            : `Updated "${res.document.title}" to v${res.document.version} (${res.reusedChunks} chunks reused, ${res.reindexedChunks} re-indexed).`,
        );
        setEditingDocId(null);
      } else {
        const res = await client.createBoardDocument(board.id, {
          title: docTitle.trim(),
          content: docContent,
          sourceType: docSourceType,
          visibility: docVisibility,
        });
        setDocsNotice(
          `Indexed "${res.document.title}" (v${res.document.version}, ${res.reindexedChunks} heading-aligned chunks).`,
        );
      }
      setDocTitle("");
      setDocContent("");
      setDocSourceType("markdown");
      setDocVisibility("board");
      loadDocuments();
    } catch (err) {
      setDocsError(
        err instanceof Error ? err.message : "Could not index document.",
      );
    } finally {
      setSavingDoc(false);
    }
  }

  function startEditDocument(doc: DocumentDto) {
    setEditingDocId(doc.id);
    setDocTitle(doc.title);
    setDocContent(doc.content);
    setDocSourceType(doc.sourceType);
    setDocVisibility(doc.visibility);
    setDocsNotice("");
    setDocsError("");
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="row" role="tablist" aria-label="Ask board views">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "ask"}
          className={tab === "ask" ? "primary" : "secondary"}
          onClick={() => setTab("ask")}
        >
          Ask
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "docs"}
          className={tab === "docs" ? "primary" : "secondary"}
          onClick={() => setTab("docs")}
        >
          Knowledge docs ({docs.length})
        </button>
      </div>

      {tab === "ask" && (
        <>
          <p className="summary">
            Status, counts, and blocker questions run against{" "}
            <strong>exact PostgreSQL SQL</strong>. Rationale and specification
            questions search indexed board documents with{" "}
            <strong>hybrid FTS + pgvector</strong> and abstain when evidence is
            missing.
          </p>

          <div className="flex flex-wrap gap-1.5">
            {SUGGESTED_QUESTIONS.map((sample) => (
              <button
                key={sample}
                type="button"
                className="secondary min-h-7.5 px-2.5 py-1 text-[0.82rem]"
                disabled={asking}
                onClick={() => {
                  setQuestion(sample);
                  void submitQuestion(sample);
                }}
              >
                {sample}
              </button>
            ))}
          </div>

          <form onSubmit={handleAskSubmit}>
            <label>
              Ask about “{board.name}”
              <input
                type="text"
                required
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="e.g. Why did we choose PostgreSQL? or What tasks are blocked?"
              />
            </label>
            <button
              type="submit"
              className="primary"
              disabled={asking || question.trim().length < 2}
            >
              {asking ? "Searching…" : "Ask board"}
            </button>
          </form>

          {askError && <p role="alert">{askError}</p>}

          {response && (
            <section
              className={`ask-result flex flex-col gap-2.5 rounded-panel border border-solid bg-paper p-3 ${response.abstained ? "ask-abstained border-warning" : "border-line"}`}
              aria-label="Board answer"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span
                  className={
                    response.abstained
                      ? "badge badge-warn"
                      : response.route === "sql"
                        ? "badge badge-ok"
                        : "badge badge-inferred"
                  }
                >
                  {response.abstained
                    ? "Abstained · No grounded evidence"
                    : response.route === "sql"
                      ? "Exact SQL"
                      : response.route === "hybrid"
                        ? "Exact SQL + Hybrid RAG"
                        : "Hybrid RAG (FTS + pgvector)"}
                </span>
                <small className="block text-[0.8rem] opacity-75">
                  {response.usage.model} · {response.usage.latencyMs}ms
                </small>
              </div>

              <p className="ask-answer m-0 text-[0.94rem] whitespace-pre-wrap">
                {response.answer}
              </p>

              {response.citations.length > 0 && (
                <div className="citation-section">
                  <h3>Citations ({response.citations.length})</h3>
                  <ul className="detail-list">
                    {response.citations.map((cit, idx) =>
                      cit.kind === "task" ? (
                        <li className="citation-card" key={cit.id}>
                          <button
                            type="button"
                            className="citation-link"
                            onClick={() =>
                              open({ type: "view-task", id: cit.taskId })
                            }
                          >
                            <strong>
                              [{idx + 1}] {cit.taskKey}
                            </strong>{" "}
                            {cit.title}
                          </button>
                          <small className="block text-[0.8rem] opacity-75">
                            Column: {cit.columnName} · Priority: {cit.priority}
                          </small>
                        </li>
                      ) : (
                        <li className="citation-card" key={cit.id}>
                          <button
                            type="button"
                            className="citation-link"
                            onClick={() => {
                              setHighlightedDocId(cit.documentId);
                              setTab("docs");
                            }}
                          >
                            <strong>
                              [{idx + 1}] {cit.documentTitle}
                            </strong>{" "}
                            (v{cit.documentVersion}) · {cit.sectionHeading}
                          </button>
                          <p className="m-0 text-[0.86rem] text-ink">
                            {cit.excerpt}
                          </p>
                          <small className="block text-[0.8rem] opacity-75">
                            Anchor: #{cit.anchor} · FTS:{" "}
                            {cit.ftsScore.toFixed(3)} · Vector:{" "}
                            {cit.vectorScore.toFixed(3)}
                          </small>
                        </li>
                      ),
                    )}
                  </ul>
                </div>
              )}
            </section>
          )}
        </>
      )}

      {tab === "docs" && (
        <>
          {docsError && <p role="alert">{docsError}</p>}
          {docsNotice && <p role="status">{docsNotice}</p>}

          <fieldset>
            <legend>Indexed documents ({docs.length})</legend>
            {loadingDocs && <p>Loading…</p>}
            {!loadingDocs && docs.length === 0 && (
              <p className="summary">
                No knowledge documents indexed for this board yet. Add a
                Markdown spec, brief, or ADR below.
              </p>
            )}
            {docs.map((doc) => (
              <div
                className={`member-row ${highlightedDocId === doc.id ? "rounded-lg border border-solid border-accent p-2" : ""}`}
                key={doc.id}
              >
                <div>
                  <strong>{doc.title}</strong>{" "}
                  <span className="badge">v{doc.version}</span>{" "}
                  <span className="badge">{doc.visibility}</span>
                  <small>
                    {doc.sectionCount} sections · {doc.chunkCount} chunks ·{" "}
                    {doc.embeddingModel} · #{doc.contentHash.slice(0, 8)}
                  </small>
                </div>
                {canWrite && (
                  <div className="row">
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => startEditDocument(doc)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={async () => {
                        if (!client) return;
                        setDocsError("");
                        try {
                          await client.deleteDocument(doc.id);
                          setDocsNotice(
                            `Deleted "${doc.title}" and its chunks.`,
                          );
                          if (editingDocId === doc.id) {
                            setEditingDocId(null);
                            setDocTitle("");
                            setDocContent("");
                          }
                          loadDocuments();
                        } catch (err) {
                          setDocsError(
                            err instanceof Error
                              ? err.message
                              : "Could not delete document.",
                          );
                        }
                      }}
                    >
                      Delete
                    </button>
                  </div>
                )}
              </div>
            ))}
          </fieldset>

          {canWrite && (
            <fieldset>
              <legend>
                {editingDocId
                  ? "Update & incrementally re-index document"
                  : "Index Markdown document"}
              </legend>
              <form onSubmit={handleSaveDocument}>
                <label>
                  Document title
                  <input
                    type="text"
                    required
                    value={docTitle}
                    onChange={(e) => setDocTitle(e.target.value)}
                    placeholder="e.g. CompanyLens Architecture Decision Record"
                  />
                </label>
                <div className="row">
                  <label>
                    Type
                    <select
                      value={docSourceType}
                      onChange={(e) =>
                        setDocSourceType(
                          e.target.value as DocumentSourceTypeDto,
                        )
                      }
                    >
                      <option value="markdown">Markdown spec</option>
                      <option value="brief">Project brief</option>
                      <option value="adr">ADR</option>
                      <option value="notes">Notes</option>
                    </select>
                  </label>
                  <label>
                    Visibility
                    <select
                      value={docVisibility}
                      onChange={(e) =>
                        setDocVisibility(
                          e.target.value as DocumentVisibilityDto,
                        )
                      }
                    >
                      <option value="board">This board only</option>
                      <option value="workspace">Whole workspace</option>
                      <option value="private">Private (only me)</option>
                    </select>
                  </label>
                </div>
                <label>
                  Upload .md / .txt (optional)
                  <input
                    type="file"
                    accept=".md,.markdown,.txt,text/markdown,text/plain"
                    onChange={(e) => void handleFileUpload(e)}
                  />
                </label>
                <label>
                  Markdown content
                  <textarea
                    rows={6}
                    required
                    value={docContent}
                    onChange={(e) => setDocContent(e.target.value)}
                    placeholder={
                      "# Decision\n\n## Rationale\nExplain why this choice was made..."
                    }
                  />
                </label>
                <div className="row">
                  {editingDocId && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => {
                        setEditingDocId(null);
                        setDocTitle("");
                        setDocContent("");
                      }}
                    >
                      Cancel edit
                    </button>
                  )}
                  <button
                    type="submit"
                    className="primary"
                    disabled={savingDoc}
                  >
                    {savingDoc
                      ? "Indexing…"
                      : editingDocId
                        ? "Save & re-index"
                        : "Index document"}
                  </button>
                </div>
              </form>
            </fieldset>
          )}
        </>
      )}
    </div>
  );
}
