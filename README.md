# Folio — Full-Stack AI Kanban Platform

A resilient, accessible **Next.js 16 + NestJS 11 + PostgreSQL (`pgvector`)** Kanban platform that operates seamlessly in two modes:

- **Local / Offline Mode** (zero backend required): browser `localStorage` persistence (`kanban.workspace.v1`), Web Locks conflict recovery, JSON backup/export, 1,000-task column pagination, full keyboard drag-and-drop, and mobile reflow.
- **Full-Stack Collaborative AI Platform** (`NEXT_PUBLIC_API_URL`): multi-workspace RBAC, optimistic-concurrency persistence, real-time Socket.IO sync, AI task refinement & Markdown brief import, standalone stdio **MCP server** for coding agents, hybrid **pgvector + full-text RAG** project memory, progressive **WebMCP** browser tools, revisioned **AI Sprint Planner** with dashed preview cards & SQL-verified summaries, **GitHub App** raw-body HMAC webhooks with async PR diff summaries, and a **30-case evaluation suite** with operational guardrails.

---

## Architecture

```mermaid
flowchart TD
    User[Developer] --> UI["Folio UI (Next.js 16 / React 19)"]
    UI --> Store["BoardStore Adapter"]
    Store -->|"Local mode (offline)"| Local["LocalWorkspaceStore (localStorage + Web Locks)"]
    Store -->|"API mode (NEXT_PUBLIC_API_URL)"| API["NestJS 11 API (api/)"]
    Agent["Coding Agent (Cursor / Codex)"] --> MCP["Stdio MCP Server (mcp/)"]
    MCP -->|"Scoped AgentToken"| API
    BrowserAgent["Browser Assistant"] --> WebMCP["WebMCP Adapter (document.modelContext)"]
    WebMCP --> UI
    GitHub["GitHub App Webhooks"] -->|"Raw-body HMAC-SHA256"| API
    API --> Guard["Rate Limit · Payload Caps · RBAC · Quotas"]
    Guard --> DB[("PostgreSQL 16 + pgvector")]
    Guard --> RT["Socket.IO Gateway (persist-before-emit)"]
    RT --> UI
    Guard --> AI["AI Services · Hybrid RAG · Sprint Planner · Async Diff Queue"]
```

---

## Capabilities Built Across Phases 1–10

1. **Persistence & Optimistic Concurrency** (`api/src/boards/`, `api/src/tasks/`, `src/board/apiStorage.ts`): PostgreSQL + Prisma schema with persistent board-scoped task keys (`PL-1`), workflow categories (`backlog`, `todo`, `in_progress`, `review`, `done`, `custom`), atomic `Board.revision` locking (`409 Conflict` recovery), and non-destructive `localStorage` import preview.
2. **Identity, Workspaces & RBAC** (`api/src/auth/`, `api/src/workspaces/`): `scrypt` password hashing, HTTP-only session cookies, centralized `AccessPolicyService` (`OWNER`/`EDITOR`/`VIEWER` with `404` cross-workspace isolation), expiring single-use invitations, and persisted `ActivityEvent` audit logs.
3. **AI Task Refinement & Brief Import** (`api/src/ai/`, `shared/brief-validation.ts`): Zod-validated structured outputs, field-level diff accept/reject in `TaskDetails`, Markdown brief parsing with stable `sourceIds`, duplicate/cycle/unknown-dependency checks, and `AiRun` telemetry.
4. **Standard Stdio MCP Server for Coding Agents** (`mcp/`): Official TypeScript MCP SDK (`stdio` transport, `stderr`-only logs) exposing 12 tools (`list_boards`, `get_board`, `get_task`, `get_task_dependencies`, `get_next_task`, `claim_task`, `add_comment`, `submit_for_review`, `create_task`, `update_task`, `move_task`, `search_project_knowledge`) backed by revocable scoped `AgentToken` credentials and a strict **human-controlled `DONE` boundary**.
5. **Real-Time Collaboration** (`api/src/realtime/`, `src/board/ActivityPanel.tsx`): Authenticated Socket.IO gateway using persist-before-emit, revision-based reconciliation, and immediate room eviction upon membership revocation.
6. **Project Memory with Hybrid RAG** (`api/src/knowledge/`, `shared/knowledge-chunking.ts`, `src/board/AskBoardPanel.tsx`): Incremental heading-aligned Markdown chunking with SHA-256 reuse, `pgvector` + PostgreSQL `tsvector` Reciprocal Rank Fusion, pre-model visibility filtering, SQL-vs-RAG intent routing, clickable `#doc-` / `#task-` citations, and missing-evidence abstention.
7. **Optional WebMCP Browser Tools** (`src/board/webmcp.ts`, `src/board/BoardFilterBar.tsx`): SSR-safe feature detection of Chrome's `document.modelContext.registerTool(tool, { signal })` with `AbortController` cleanup, exposing `filter_board`, `highlight_tasks`, `open_task`, `get_current_selection`, and `preview_board_changes`.
8. **AI Sprint Planner & Deterministic Summaries** (`api/src/planner/`, `shared/sprint-planner.ts`, `src/board/SprintPlannerPanel.tsx`): Revisioned `SprintProposal` diffs with 3-color DFS cycle detection, Kahn's topological sort, dashed-outline preview cards on the board with per-item rejection, atomic transactional apply, SQL-computed stand-up/weekly summaries with workflow state durations, and an opt-in scheduled worker.
9. **GitHub App Integration** (`api/src/github/`, `shared/github-utils.ts`, `src/board/GitHubIntegrationPanel.tsx`): One-repo-per-board linking, raw-body `X-Hub-Signature-256` HMAC verification (`timingSafeEqual`), atomic `X-GitHub-Delivery` deduplication, PR/commit/CI check linking by `taskKey`, ready-PR auto-move to `REVIEW` (while merged PRs post audit comments and never auto-complete `DONE`), and async `GitHubDiffJob` summarization with commit SHA attribution and omitted-file disclosure.
10. **Evaluation Suite & Operational Guardrails** (`evals/cases.json`, `scripts/run-evals.mjs`, `api/src/common/rate-limit.middleware.ts`, `shared/security-redaction.ts`, `api/src/demo/`): 30 labelled cases across planning, retrieval, grounding, abstention, agent behavior, and adversarial security; bucketed rate limits (`429`), route-aware payload caps (`413`), per-user/workspace/daily-USD AI quotas, secret redaction, enriched `GET /health`, and an isolated resettable demo workspace (`POST /demo/reset`).

---

## Quick Start

Use **Node 22.13+** and **npm**.

### Option A — Local / Offline Mode (No Database)

```sh
npm ci
npm run dev
```

Open `http://localhost:3000`. Starter boards from `src/board/data.json` persist locally under `kanban.workspace.v1` with Web Locks conflict recovery and JSON import/export in **Board actions → Backups**.

### Option B — Full-Stack Mode (PostgreSQL 16 + pgvector + NestJS API)

```sh
# 1. Start PostgreSQL 16 with pgvector (add `--profile queue` for optional Redis)
npm run db:up

# 2. Install & configure API + MCP packages
npm ci
npm run api:install
npm run mcp:install
cp .env.example api/.env

# 3. Run Prisma migrations, seed demo accounts, and build API
npm run api:generate
npm run api:migrate
npm run api:seed
npm run api:build

# 4. Run API (Terminal 1) and API-backed Next.js UI (Terminal 2)
npm run api:dev
npm run dev:api
```

Open `http://127.0.0.1:3000` and sign in with the seeded local demo owner (`alice@folio.local` / `demo-password-123`) or collaborator (`bob@folio.local` / `demo-password-123`). To reset the isolated demo sandbox back to starter boards, open **Workspace & access → Workspaces → Reset demo workspace** (or `POST /demo/reset`).

### Option C — Connect a Coding Agent via Stdio MCP

1. Sign in to the UI and open **Workspace & access → Agent tokens** to mint a scoped token (`KANBAN_AGENT_TOKEN`).
2. Build and launch the stdio server:

```sh
npm run mcp:build
KANBAN_API_URL=http://127.0.0.1:4000 KANBAN_AGENT_TOKEN=agtk_... npm run mcp:start
```

---

## Verification & Evaluation Commands

```sh
# Frontend lint, typecheck, unit tests & production build
npm run lint
npm run typecheck
npm test
npm run build

# Backend typecheck, build & PostgreSQL integration tests
npm run api:typecheck
npm run api:build
npm run api:test

# Standalone stdio MCP server checks
npm run mcp:typecheck
npm run mcp:build
npm run mcp:test

# 30-case labelled evaluation suite & operational guardrails
npm run eval:ci
# Optional explicit live-model run (spend-capped):
# OPENAI_API_KEY=sk-... EVAL_MAX_SPEND_USD=1.00 npm run eval:live

# Playwright E2E suites (local offline mode + full-stack API mode)
npx playwright install chromium firefox webkit
npm run test:e2e -- --project=chromium
npm run test:e2e:api
```

---

## Documentation & Project Layout

- `src/app/`, `src/board/` — Next.js 16 App Router UI, `BoardStore` adapters, keyboard DnD, WebMCP, Sprint Planner, Ask this board, and GitHub integration panels.
- `api/` — Standalone NestJS 11 API, Prisma schema & SQL migrations (`api/prisma/`), Socket.IO gateway, hybrid RAG, sprint planner, GitHub webhooks, and PostgreSQL integration tests (`api/test/`).
- `mcp/` — Standalone TypeScript stdio MCP server for coding agents.
- `shared/` — Shared Zod 4 contracts, brief/sprint graph validators, heading-aligned chunker, GitHub diff summarizer, and secret redaction utilities.
- `evals/cases.json` & `scripts/run-evals.mjs` — 30-case labelled evaluation dataset and deterministic/live runner.
- `docs/operations-and-deployment.md` — Production configuration, rate limits, quotas, health checks, PostgreSQL backup/restore, and security boundaries.
- `docs/implementation-progress.md` — Chronological stage-by-stage engineering handoff log across Phases 0–10.
