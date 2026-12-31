# AgentLane — Full Feature List

This document provides a complete inventory of implemented features across **AgentLane**, covering both **Local / Offline Mode** (zero-backend Next.js app) and **Full-Stack Collaborative AI Mode** (`Next.js 16` + `NestJS 11` + `PostgreSQL 16 / pgvector` + `Socket.IO` + standalone `stdio` MCP server).

---

## 1. Core Kanban Board & User Experience (`src/board/`)

- **Multi-Board Project Workspace**
  - Create, switch, edit, and delete boards from the collapsible sidebar.
  - Persistent board-scoped task keys (e.g., `PL-1`, `CL-12`) rendered on cards alongside fallback local references.
  - Workflow column categories (`backlog`, `todo`, `in_progress`, `review`, `done`, `custom`) that preserve workflow semantics (such as completion counts and agent review targets) even when columns are renamed.
- **Columns & Tasks**
  - Add, rename, reorder, and delete columns with case/whitespace-insensitive uniqueness validation (`NFKC` + lowercase).
  - Quick-add tasks directly into any column (`+`), or create/edit/delete tasks with title, description, priority (`urgent`, `high`, `medium`, `low`), subtasks with live completion progress, acceptance criteria, and task-to-task dependencies (`dependsOnTaskIds`).
  - Move tasks via pointer drag-and-drop, touch drag, full keyboard drag-and-drop (`Space` to lift/drop, arrow keys to move/reorder, `Escape` to cancel), or accessible status selector inside the task dialog.
  - Task comments & review evidence thread on each task showing human, agent, and system attribution.
- **Board Filtering & Highlighting (`src/board/BoardFilterBar.tsx`, `src/board/boardFilter.ts`)**
  - Toggleable filter bar under **Board actions → Filter & highlight tasks** to filter by keyword, column, priority, or blocked state, and highlight specific cards by task key.
- **Scalability, Accessibility & Responsive Design**
  - Default 3-card column previews with **Show more** / **Show fewer** keyboard focus management.
  - Range-picker pagination for lanes exceeding 100 tasks (profiled up to 1,000+ cards) with **Show all tasks** toggle for cross-range dragging.
  - Draft protection in native dialogs (prompts before discarding unsaved form edits on `Escape`, backdrop click, or explicit close) and automatic focus restoration after mutations.
  - Desktop, tablet, and narrow mobile layouts (stacked sidebar & columns in portrait view, side-by-side layout during mobile keyboard dragging, axe-core verified accessibility).

---

## 2. Dual-Mode Persistence, Concurrency & Backups (`src/board/storage.ts`, `src/board/apiStorage.ts`, `api/`)

- **Local / Offline Mode (No Backend Required)**
  - Persists boards in browser `localStorage` (`kanban.workspace.v1`) with Web Locks exclusive-save coordination and cross-tab live updates.
  - Conflict preservation (**Keep changed boards as copies**), storage-full retry (**Retry saving**), and non-destructive corruption recovery (**Archive and repair**).
  - JSON workspace export and validated JSON backup import (up to 10 MiB, assigning fresh IDs, warning on oversized exports).
- **Full-Stack PostgreSQL + NestJS API Mode (`NEXT_PUBLIC_API_URL`)**
  - Pluggable `BoardStore` adapter with optimistic UI updates, sequential per-board mutation dispatch, temporary-to-server ID reconciliation, and rollback/recovery banners (**Reload latest** / **Retry saving**).
  - Atomic optimistic-concurrency locking via `Board.revision` on `POST /tasks/:taskId/move` and write routes, returning `409 Conflict` with the latest board snapshot on stale revisions so concurrent edits never silently overwrite each other.
  - Idempotent JSON backup export/import (`POST /boards/import`) with duplicate-column validation and idempotency keys (`ImportBatch`) so repeated imports never duplicate boards.
  - Browser `localStorage` mode is strictly opt-in for dev/testing via `KANBAN_ALLOW_LOCAL_MODE=true` and hidden from end users in normal deployments.

---

## 3. Identity, Workspaces, RBAC & Audit History (`api/src/auth/`, `api/src/workspaces/`, `api/src/activity/`)

- **Authentication & Sessions**
  - Email/password registration, sign-in, session restore (`GET /auth/me`), and sign-out using `scrypt` password hashing and database-backed opaque tokens in HTTP-only session cookies (`kanban_session`).
  - Optional **Google OAuth 2.0 + PKCE + OIDC** sign-up and sign-in (`GET /auth/providers`, `GET /auth/google/start`, `GET /auth/google/callback`) with HMAC-signed HTTP-only state cookies, `id_token` (`iss`/`aud`/`exp`/`nonce`/`email_verified`) verification, open-redirect validation, passwordless account + workspace creation, and automatic verified-email linking onto existing accounts.
- **Multi-Workspace Management & Invitations**
  - Create and switch between workspaces in **Workspace & access** (`src/board/WorkspacePanel.tsx`).
  - Expiring, single-use workspace invitations (`POST /workspaces/:id/invitations`, `POST /invitations/accept`, revocation support) with role selection.
- **Centralized Role-Based Access Control (RBAC)**
  - Workspace roles: `OWNER`, `EDITOR`, and `VIEWER` enforced by `AccessPolicyService`.
  - Read-only enforcement for viewers (`403 Forbidden` on write attempts) and strict cross-workspace isolation (`404 Not Found` on guessed board/task/document IDs from other workspaces).
  - Member management (role promotion/demotion and member removal).
- **Persisted Activity Log**
  - Durable `ActivityEvent` audit records capturing workspace/board/task/comment/membership/sprint/GitHub events with `user`, `agent`, or `system` attribution, viewable in **Board activity** (`src/board/ActivityPanel.tsx`) and **Workspace & access**.

---

## 4. Real-Time Collaboration (`api/src/realtime/`)

- **Authenticated Socket.IO Gateway**
  - Session-authenticated WebSocket handshakes with per-board membership authorization.
  - **Persist-before-emit** architecture: database transactions commit and record `ActivityEvent` rows before broadcasting `{ eventId, boardRevision, payload }` frames.
  - Live synchronization of board edits, card moves, task comments, sprint proposals, and GitHub webhook moves across browsers without page reload.
  - Client-side revision deduplication, automatic snapshot refetch on reconnect/revision gaps, and graceful REST-only fallback.
  - Immediate Socket.IO room eviction when a user's workspace membership is removed or revoked.

---

## 5. AI Task Refinement & Specification Brief Import (`api/src/ai/`, `shared/brief-validation.ts`)

- **Model Provider Abstraction**
  - Server-side `AiModelProvider` interface supporting live OpenAI-compatible models (`AI_PROVIDER=openai`) and a deterministic offline stub (`AI_PROVIDER=stub`) with Zod-validated structured JSON outputs, timeouts, bounded retries, and `AiRun` telemetry (provider, model, prompt version, latency, tokens, estimated USD cost).
- **Refine with AI (`src/board/TaskDetails.tsx`)**
  - Generates proposed improvements for task description, subtasks, and acceptance criteria with optional focus instructions.
  - Field-level review UI allowing users to selectively accept or reject the description, individual subtasks, and individual acceptance criteria before committing.
- **Create Board from Markdown Brief (`src/board/BriefImportPanel.tsx`)**
  - Accepts pasted Markdown or uploaded `.md` files (e.g., `fixtures/companylens-brief.md`).
  - Parses headings into stable `sourceIds`, tracks brief section coverage, flags inferred tasks and near-duplicate titles, runs dependency cycle and unknown-dependency validation (re-validated live when cards are edited or removed), and commits the approved board atomically in a single idempotent transaction.

---

## 6. Standard Stdio MCP Server for Coding Agents (`mcp/`, `api/src/auth/`)

- **Scoped Agent Authentication**
  - Mint, inspect, and immediately revoke scoped `AgentToken` credentials (`board:read`, `task:read`, `task:claim`, `task:comment`, `task:submit_review`, `task:write`) stored as SHA-256 hashes and capped to a subset of the issuing user's permissions.
- **Official TypeScript MCP SDK Server (`mcp/src/server.ts`)**
  - Standard `stdio` transport with diagnostics routed strictly to `stderr`, usable from Cursor, Codex, or MCP Inspector even with the browser closed.
  - **12 Registered MCP Tools**:
    1. `list_boards` — list accessible workspace boards.
    2. `get_board` — fetch columns, tasks, and revision for a board.
    3. `get_task` — fetch full task details, subtasks, acceptance criteria, and comments.
    4. `get_task_dependencies` — inspect upstream/downstream task dependency graph.
    5. `get_next_task` — deterministic SQL selection ordered by priority → board position → ID, excluding archived, assigned, blocked, or completed tasks.
    6. `claim_task` — atomic concurrency-safe claim assigning the agent and moving the task to `IN_PROGRESS` (`409` on racing claims).
    7. `add_comment` — post agent-attributed notes or progress updates.
    8. `submit_for_review` — log structured review summary, tests run, and evidence comments while moving the task to `REVIEW`.
    9. `create_task` — create scoped tasks on authorized boards.
    10. `update_task` — update task fields within permitted scopes.
    11. `move_task` — move tasks across non-`DONE` columns with optimistic revision checks.
    12. `search_project_knowledge` — query indexed board/workspace project memory via hybrid RAG.
- **Human-Review `DONE` Boundary**
  - Backend policies strictly block any `AgentToken` from moving a task into a `DONE` column (`403 Forbidden`), ensuring humans retain final approval.

---

## 7. Project Memory with Hybrid RAG (`api/src/knowledge/`, `shared/knowledge-chunking.ts`, `src/board/AskBoardPanel.tsx`)

- **Versioned Document Store & Incremental Indexing**
  - Stores `Document`, `DocumentSection`, and `DocumentChunk` records with source types (`brief`, `adr`, `notes`, `runbook`), visibility levels (`board`, `workspace`, `private`), `contentHash`, PostgreSQL `tsvector`, and `pgvector` embeddings (`local` deterministic 384-dim or `openai` embeddings).
  - Heading-aligned Markdown chunking reuses unchanged chunk hashes on document edits and cascades deletes cleanly so stale chunks never leak into search.
- **Hybrid Retrieval & Access Filtering**
  - Filters strictly by `workspaceId`, `boardId`, and visibility (`private` docs restricted to their owner) **before** retrieval ranking or model exposure.
  - Combines full-text search (`tsvector`) and `pgvector` cosine similarity via Reciprocal Rank Fusion (RRF), with selectable `hybrid`, `keyword`, or `vector` search modes.
- **Ask This Board (`src/board/AskBoardPanel.tsx`)**
  - Separates exact operational questions (counts, statuses, blockers, column totals → deterministic SQL routing) from conceptual/rationale questions ("why" → hybrid RAG retrieval).
  - Returns server-constructed clickable citations (`#task-<id>` and `#doc-<id>`) and cleanly abstains (`abstained: true`) with zero fabricated citations when supporting evidence is missing.

---

## 8. Optional WebMCP Browser Tools (`src/board/webmcp.ts`)

- **SSR-Safe Feature Detection & Lifecycle Cleanup**
  - Safely detects Chrome's `document.modelContext.registerTool(tool, { signal })` inside `useEffect` (zero SSR hydration mismatch, zero impact in browsers without WebMCP).
  - Manages tool registration/unregistration cleanly via `AbortController` across React StrictMode remounts, board switches, and sign-out.
  - Includes `createMockWebMcpHost()` for deterministic Playwright CI verification.
- **5 Board-Scoped Browser Tools** (wrapping ordinary React UI controls without bypassing backend RBAC):
  1. `filter_board` — apply or clear search, column, priority, and blocked-task filters.
  2. `highlight_tasks` — visually highlight specific cards by task key.
  3. `open_task` — open a task's detail dialog by ID or key.
  4. `get_current_selection` — inspect active board, open task, active filters, and highlighted cards.
  5. `preview_board_changes` — display or clear non-destructive dashed-outline sprint proposal previews on the board (never auto-applies writes).

---

## 9. AI Sprint Planner & Automated Summaries (`api/src/planner/`, `shared/sprint-planner.ts`, `src/board/SprintPlannerPanel.tsx`)

- **Revisioned Sprint Proposals**
  - Generates stored `SprintProposal` records with `baseBoardRevision`, 24-hour expiration, scope, and typed diffs (`create_task`, `move_task`, `update_priority`, `add_dependency`).
  - Pure graph validator (`shared/sprint-planner.ts`) runs 3-color DFS cycle detection across combined existing + proposed dependencies, Kahn's topological sort, `DONE`-column guardrails, and per-item subset revalidation.
- **Interactive On-Board Preview & Atomic Apply**
  - Renders proposed cards directly on the Kanban board with dashed outlines (`.card-preview`) and a **Sprint Preview Banner**.
  - Supports rejecting individual proposed items directly on the board or inside the review dialog, dynamically blocking **Apply** if a dropped item breaks a dependent task.
  - Commits the approved subset inside a single `prisma.$transaction` that revalidates dependencies and bumps `Board.revision` (rejecting stale revisions or expired proposals with `409 Conflict`).
- **Deterministic Stand-Up & Weekly Summaries**
  - Computes task counts, column breakdowns, window throughput, human-vs-agent activity, and workflow state durations (`avgHoursInState`, `maxHoursInState`, `longestStalledTasks`) deterministically in SQL/code from `Task`, `TaskDependency`, and `ActivityEvent` tables, linked with clickable `#task-<id>` citations.
  - Includes an opt-in `SummarySchedulerService` (`SUMMARY_SCHEDULER_ENABLED=false` by default) with per-board UTC stand-up and weekly schedules (`SummarySchedule`) and deduplication.

---

## 10. GitHub App Integration (`api/src/github/`, `shared/github-utils.ts`, `src/board/GitHubIntegrationPanel.tsx`)

- **One-Repo-Per-Board Linking**
  - Enforces strict 1:1 mapping (`boardId @unique`, `repositoryId @unique`, `409 Conflict` on duplicate repo binding) storing installation ID, repository ID, `owner/repo`, and one-time disclosed webhook secret via **Board actions → GitHub integration**.
- **Hardened Webhook Receiver (`POST /webhooks/github`)**
  - Captures exact raw HTTP request bytes (`api/src/common/raw-body.middleware.ts`) to verify `X-Hub-Signature-256` with `crypto.timingSafeEqual` (`401` on missing/tampered signatures).
  - Validates repository-to-board mapping (`404`) and installation ID match (`403`), and atomically deduplicates deliveries by `X-GitHub-Delivery` (`GitHubWebhookDelivery`).
- **PR, Commit & CI Check Linking + Human-Controlled `DONE`**
  - Extracts board-scoped task keys (`extractTaskKeys`) from PR titles, branch names, bodies, commit messages (`push`), and CI checks (`check_run` / `check_suite`).
  - Automatically moves linked tasks to `REVIEW` when a ready non-draft PR opens (broadcast live via Socket.IO).
  - Merged PRs record a system audit comment and **never** auto-move tasks to `DONE`.
- **Async PR Diff Summarization Queue (`DiffQueueService`)**
  - Persists `GitHubDiffJob` records and processes PR diffs asynchronously off the webhook HTTP path (with optional `redis:7-alpine` under Docker Compose `profiles: ["queue"]`).
  - Evaluates diffs against task acceptance criteria (`addressed` / `partial` / `unverified`) with commit SHA attribution, strict file/patch budgets (12 files / 24,000 chars), lockfile/generated/binary filtering, and explicit omitted-file disclosure displayed in `TaskDetails` under **GitHub activity**.

---

## 11. Evaluation Suite, Operational Guardrails & DevOps (`evals/`, `api/src/common/`, `docs/`)

- **30-Case Labelled Evaluation Suite (`evals/cases.json`, `scripts/run-evals.mjs`)**
  - 30 labelled cases across 6 categories (5 each): `planning`, `retrieval`, `grounding`, `abstention`, `agent_behavior`, and `adversarial`.
  - `npm run eval:ci`: deterministic zero-spend PR CI execution against PostgreSQL emitting `[EvalReport]` with model, embedding model, prompt versions, retrieval version, pass rate, and cost.
  - `npm run eval:live`: explicit paid-model mode requiring `OPENAI_API_KEY` and a positive `EVAL_MAX_SPEND_USD` spend cap.
- **API Guardrails & Security Controls**
  - **Bucketed Sliding-Window Rate Limiter** (`api/src/common/rate-limit.middleware.ts`): separate limits for `auth`, `ai`, `webhook`, and `general` routes with `X-RateLimit-*`, `Retry-After`, and `429 Too Many Requests`.
  - **Route-Aware Payload Caps** (`api/src/common/raw-body.middleware.ts`): `1mb` default (`API_MAX_JSON_BODY`), `10mb` for `/boards/import`, `2mb` for `/webhooks/github`, `/documents`, and `/ai/brief/*`, returning clean `413 Payload Too Large` JSON responses.
  - **AI Quotas & Cost Budgets** (`api/src/ai/ai.service.ts`): per-user hourly cap, per-workspace hourly cap, and 24-hour workspace USD spend cap (`AI_MAX_DAILY_COST_USD`).
  - **Secret Redaction & Prompt-Injection Telemetry** (`shared/security-redaction.ts`): redacts OpenAI keys, Google OAuth client secrets (`GOCSPX-`), GitHub tokens, webhook secrets, agent tokens, Bearer tokens, and DB passwords before model calls and records prompt-injection pattern flags in `AiRun.metrics`.
- **Operational Readiness & Demo Sandbox**
  - Enriched `GET /health` endpoint reporting database connectivity, uptime, version, active AI provider, and demo reset availability (`503` on DB outage).
  - Isolated resettable demo sandbox (`POST /demo/reset`, plus **Workspace & access → Workspaces → Reset demo workspace**) strictly restricted to `LOCAL_DEMO_WORKSPACE_SLUG` for its `OWNER`.
  - Full operations runbook (`docs/operations-and-deployment.md`), stage-by-stage progress log (`docs/implementation-progress.md`), and multi-job GitHub Actions CI (`.github/workflows/checks.yml` covering frontend checks, cross-browser/visual Playwright tests, and PostgreSQL `pgvector` API/MCP/eval checks).
