# AgentLane — Full-Stack AI Kanban Platform

A resilient, accessible **Next.js 16 + NestJS 11 + PostgreSQL (`pgvector`)** collaborative AI Kanban platform featuring multi-workspace RBAC, optimistic-concurrency persistence, real-time Socket.IO sync, AI task refinement & Markdown brief import, standalone stdio **MCP server** for coding agents, hybrid **pgvector + full-text RAG** project memory, progressive **WebMCP** browser tools, revisioned **AI Sprint Planner** with dashed preview cards & SQL-verified summaries, **GitHub App** raw-body HMAC webhooks with async PR diff summaries, and a **30-case evaluation suite** with operational guardrails.

> **Dev & test harness:** A browser `localStorage` fallback (`WorkspaceStore`) is retained strictly for backend-free frontend development and UI/visual/accessibility tests, and is disabled unless explicitly enabled with `KANBAN_ALLOW_LOCAL_MODE=true`.

---

## Architecture

```mermaid
flowchart TD
    User[Developer] --> UI["AgentLane UI (Next.js 16 / React 19)"]
    UI --> Store["BoardStore Adapter"]
    Store -->|"Dev/test only (KANBAN_ALLOW_LOCAL_MODE=true)"| Local["WorkspaceStore (localStorage + Web Locks)"]
    Store -->|"Default API mode (KANBAN_API_URL / NEXT_PUBLIC_API_URL)"| API["NestJS 11 API (api/)"]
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

1. **Persistence & Optimistic Concurrency** (`api/src/boards/`, `api/src/tasks/`, `src/board/apiStorage.ts`): PostgreSQL + Prisma schema with persistent board-scoped task keys (`PL-1`), workflow categories (`backlog`, `todo`, `in_progress`, `review`, `done`, `custom`), atomic `Board.revision` locking (`409 Conflict` recovery), and idempotent JSON backup export/import.
2. **Identity, Workspaces & RBAC** (`api/src/auth/`, `api/src/workspaces/`): `scrypt` password hashing, optional **Google OAuth 2.0 + PKCE + OIDC** sign-up/sign-in (passwordless accounts + verified-email linking), HTTP-only session cookies, centralized `AccessPolicyService` (`OWNER`/`EDITOR`/`VIEWER` with `404` cross-workspace isolation), expiring single-use invitations, and persisted `ActivityEvent` audit logs.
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

### Option A — Full-Stack Mode (PostgreSQL 16 + pgvector + NestJS API)

#### First-time setup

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
```

#### Daily run (one command)

Make sure Docker Desktop is running, then launch PostgreSQL, the NestJS API (`127.0.0.1:4000`), and the Next.js UI (`127.0.0.1:3000`) together in one terminal:

```sh
npm run dev:all
```

- Pass `npm run dev:all -- --no-db` if you are connecting to an external PostgreSQL instance instead of Docker Compose.
- To run the servers in separate terminals instead, run `npm run api:dev` in Terminal 1 and `npm run dev:api` in Terminal 2.

Open `http://127.0.0.1:3000` (a built-in 10-step walkthrough is available before signing in via **How to use AgentLane** or `http://127.0.0.1:3000/guide`). Sign in with the seeded demo owner (`alice@folio.local` / `demo-password-123`), collaborator (`bob@folio.local` / `demo-password-123`), or click **Create account** to register with email/password or **Sign up with Google**. To reset the isolated demo sandbox back to starter boards, open **Workspace & access → Workspaces → Reset demo workspace** (or `POST /demo/reset`).

#### Optional: Enable Google Sign-Up / Sign-In

1. In [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials), create an **OAuth 2.0 Client ID** (**Web application**).
2. Add your API callback URL under **Authorized redirect URIs** (matching the host you use in `NEXT_PUBLIC_API_URL` so `SameSite=Lax` cookies apply — e.g. `http://127.0.0.1:4000/auth/google/callback` or `http://localhost:4000/auth/google/callback`).
3. Set the following in `api/.env` and restart the API:

```env
GOOGLE_CLIENT_ID=your-google-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-google-client-secret
GOOGLE_CALLBACK_URL=http://127.0.0.1:4000/auth/google/callback
APP_URL=http://127.0.0.1:3000
```

### Option B — Dev / Test Local Mode (Opt-In, No Database)

Browser `localStorage` mode is disabled by default so deployments never silently drop users out of the backend. For backend-free frontend styling or running the local UI/accessibility/visual Playwright suite (`playwright.config.ts` sets this automatically):

```sh
# macOS / Linux / Git Bash
KANBAN_ALLOW_LOCAL_MODE=true npm run dev
```

```powershell
# Windows PowerShell
$env:KANBAN_ALLOW_LOCAL_MODE="true"; npm run dev
```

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

# Playwright E2E suites (opt-in local dev/test mode + full-stack API mode)
npx playwright install chromium firefox webkit
npm run test:e2e -- --project=chromium
npm run test:e2e:api
```

---

## Documentation & Project Layout

- Choose **Light**, **Dark** (Warm charcoal) or **System** using the Appearance button at the top right of the board, or the selector on the sign-in screen and guide. System follows the device by default. Explicit choices are saved in this browser under `agentlane.theme` and shared across tabs.
- `src/app/globals.css` defines the Tailwind theme and scans frontend TSX files. Pair light and dark colours with `light-dark()` in the theme. Use utilities for layouts and keep shared controls, illustrations and drag states in `src/board/board.css`. Preflight is omitted to preserve native form and dialog defaults.
- `src/app/`, `src/board/` — Next.js 16 App Router UI with Tailwind CSS v4 (`/` and `/guide`), `BoardStore` adapters, keyboard DnD, WebMCP, Sprint Planner, Ask this board, and GitHub integration panels.
- `api/` — Standalone NestJS 11 API, Prisma schema & SQL migrations (`api/prisma/`), Socket.IO gateway, hybrid RAG, sprint planner, GitHub webhooks, and PostgreSQL integration tests (`api/test/`).
- `mcp/` — Standalone TypeScript stdio MCP server for coding agents.
- `shared/` — Shared Zod 4 contracts, brief/sprint graph validators, heading-aligned chunker, GitHub diff summarizer, and secret redaction utilities.
- `scripts/` — Dev launchers (`dev-all.mjs`, `dev-api.mjs`) and the evaluation runner (`run-evals.mjs`).
- `evals/cases.json` — 30-case labelled evaluation dataset for deterministic and live-model runs.
- `docs/features.md` — Complete feature inventory across the frontend, API, AI, RAG, MCP, and GitHub workflows.
- `docs/operations-and-deployment.md` — Production configuration, rate limits, quotas, health checks, PostgreSQL backup/restore, and security boundaries.
- `docs/implementation-progress.md` — Chronological stage-by-stage engineering handoff log across Phases 0–10.
