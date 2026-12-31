# AI Kanban — Implementation Progress Log

## Current Status
- **Completed**: Stage 0 (Baseline Review), Stage 1 (Phase 1 — Persist the existing board), and Phase 2 (Identity, workspaces and access)
- **Next phase**: Phase 3 — AI task refinement and specification import (Stage 2)
- **Branch**: `main`
- **Environment**: Windows 11, Node `v22.23.4`, npm, Docker Desktop `29.9.2` (`pgvector/pgvector:pg16`)

## Stage 0 — Baseline Review
- **Actual repository stack (authoritative over initial brief assumptions)**:
  - Next.js `16.5.3` (`next build --webpack`), React `19.2`, TypeScript `5.9`, Zod `4`, `@hello-pangea/dnd` `18`.
  - Styling uses plain CSS (`src/board/board.css`, `src/app/globals.css`), not Tailwind.
  - Testing uses Vitest `4` (`tests/unit/`) and Playwright `1.55` + `@axe-core/playwright` (`tests/browser/`), not Jest.
  - Existing persistence lives in `src/board/storage.ts` (`WorkspaceStore`, `localStorage` key `kanban.workspace.v1`, Web Locks, revision conflict detection, recovery archive, JSON backup import/export in `src/board/BackupPanel.tsx`).
  - Keyboard drag-and-drop (`src/board/Columns.tsx`), dialog status move (`src/board/TaskDetails.tsx`), column CRUD (`src/board/Forms.tsx`), and 1,000-task column pagination (`src/board/useColumnPages.ts`) already exist.
- **Traced card move path**:
  1. `src/board/Columns.tsx` (`onDragEnd` -> `move`) computes absolute column index (`lane.start + destination.index`) and calls `dispatch({ type: "move", id, to, index })` (`src/board/TaskDetails.tsx` dispatches `{ type: "move", id, to }`).
  2. `src/board/WorkspaceProvider.tsx` exposes `store.dispatch`.
  3. `src/board/storage.ts` invokes `reducer(workspace, action)` in `src/board/model.ts` (`placeTask`) and persists.
  4. **Minimal-disruption seam**: Extracted a `BoardStore` interface so `ApiWorkspaceStore` plugs into `WorkspaceProvider` when `NEXT_PUBLIC_API_URL` / `KANBAN_API_URL` is configured, keeping `WorkspaceStore` intact for local mode and existing resilience/visual tests.
- **Fixtures added**: `fixtures/companylens-brief.md`

### Phase 1 — Persist the existing board
- **Outcome and user-visible changes**:
  - Added a local Docker Compose PostgreSQL 16 (`pgvector/pg16`) database, Prisma schema/migrations, repeatable seed from `src/board/data.json`, and a NestJS REST API under `api/` scoped to a local-only demo workspace (`demo-local`, bound to `127.0.0.1`).
  - Boards now carry persistent `revision`, `keyPrefix`, sequential board-scoped `taskKey` values (e.g. `PL-1`, `PS-1`), and workflow `category` on columns (`backlog`, `todo`, `in_progress`, `review`, `done`, `custom`) so renaming `"Done"` preserves completion semantics.
  - Card moves use `POST /tasks/:taskId/move` with `{ targetColumnId, beforeTaskId, expectedBoardRevision }`, transactional row locking via conditional `Board.revision` increment, integer column position compaction, and `409 Conflict` responses returning the latest board snapshot.
  - Added `ApiWorkspaceStore` with optimistic updates, sequential per-board mutation queueing, temp-ID remapping across in-flight creates, failed-save retry/rollback, and an explicit non-destructive **Saved browser boards** import section inside **Board actions -> Backups** (preview counts, download backup, idempotent server import, leaving `localStorage` untouched).
- **Files or modules to review**:
  - Infrastructure & config: `docker-compose.yml`, `.env.example`, `tsconfig.json`, `eslint.config.mjs`, `package.json`, `playwright.api.config.ts`
  - Shared contracts: `shared/contracts.ts`
  - Backend: `api/prisma/schema.prisma`, `api/prisma/migrations/20261230190000_init/migration.sql`, `api/prisma/seed.ts`, `api/src/common/local-demo.guard.ts`, `api/src/common/zod-validation.pipe.ts`, `api/src/boards/board-mapper.ts`, `api/src/boards/boards.service.ts`, `api/src/boards/boards.controller.ts`, `api/src/tasks/tasks.service.ts`, `api/src/tasks/tasks.controller.ts`, `api/src/health/health.controller.ts`
  - Frontend adapter & UI: `src/app/page.tsx`, `src/board/storeTypes.ts`, `src/board/apiClient.ts`, `src/board/apiStorage.ts`, `src/board/storage.ts`, `src/board/model.ts`, `src/board/backup.ts`, `src/board/WorkspaceProvider.tsx`, `src/board/BackupPanel.tsx`, `src/board/Columns.tsx`, `src/board/BoardView.tsx`
  - Tests: `api/test/boards-and-tasks.integration.spec.ts`, `tests/unit/apiStorage.test.ts`, `tests/browser/api-persistence.spec.ts`
- **Setup, migration and run commands**:
  - `npm run db:up`
  - `npm run api:install`
  - `npm run api:generate`
  - `npm run api:migrate`
  - `npm run api:seed`
  - `npm run api:dev` (Terminal 1: NestJS API on `http://127.0.0.1:4000`)
  - `$env:NEXT_PUBLIC_API_URL="http://127.0.0.1:4000"; npm run dev` (Terminal 2: Next.js UI connected to API)
- **Automated checks and results**:
  - `npm run lint` — PASS (0 warnings)
  - `npm run typecheck` — PASS
  - `npm test` — PASS (4 files, 18 tests)
  - `npm run api:typecheck` & `npm run api:build` — PASS
  - `npm run api:test` — PASS (5/5 integration tests against PostgreSQL, including concurrent `[200, 409]` move race and idempotent import)
  - `npm run build` — PASS
  - `npm run test:e2e:api` — PASS (3/3 API-backed Playwright E2E tests)
  - `npm run test:e2e -- --project=chromium` — PASS (40/40 local-mode tests, 3 API-only tests skipped)
- **Live integrations verified, simulated or unavailable**:
  - Verified live: Docker Compose `pgvector/pgvector:pg16`, Prisma migrations & seed, NestJS HTTP API, Next.js SSR + client API adapter in Chromium.
  - Not run in this session: Firefox and WebKit Playwright projects (only Chromium was executed locally).
  - Not applicable yet: Auth/identity (Phase 2) and AI model providers (Phase 3; no model key required).
- **One design decision and its trade-off**:
  - **Conditional `UPDATE boards SET revision = revision + 1 WHERE id = $1 AND revision = $expected` at the start of every mutating transaction** instead of optimistic checks only at commit or `SERIALIZABLE` retries. PostgreSQL immediately acquires a row-level lock on the `Board` row, serializing concurrent moves on that board cleanly so the losing request deterministically receives `409 Conflict` with the latest board snapshot without lost/duplicated cards. Trade-off: writes to the same board serialize on the board row (ideal for human/agent Kanban rates, though high-frequency bulk writes later should batch inside one transaction).
- **Manual demo steps**:
  1. Run `npm run db:up`, `npm run api:migrate`, `npm run api:seed`, and `npm run api:dev`.
  2. Start the frontend with `NEXT_PUBLIC_API_URL=http://127.0.0.1:4000` (`npm run dev`).
  3. Create, edit, and move a card into another column (including an empty column), noting its persistent key badge (e.g. `PL-1`).
  4. Open the same URL in an incognito/second browser window and confirm the exact column order and edits persist.
  5. Open **Board actions -> Backups** if you had existing `localStorage` boards to preview, download a backup, and test clicking **Import browser boards** twice without duplicating boards.
- **Remaining issues and next phase**:
  - Firefox and WebKit full E2E matrix not re-run locally (CI runs all three browsers).
  - `LocalDemoGuard` is intentionally local-only (`127.0.0.1`); Phase 2 will replace it with real session authentication, workspace memberships (`OWNER`/`EDITOR`/`VIEWER`), expiring invitations, and `ActivityEvent` audit logging.

### Phase 2 — Identity, workspaces and access
- **Outcome and user-visible changes**:
  - Replaced `LocalDemoGuard` with verified server-side session authentication (`User`, `Session`, `HttpOnly; SameSite=Lax` cookie `kanban_session`, `scrypt` password hashing with per-user salt and `timingSafeEqual`). Every private API endpoint now enforces `SessionAuthGuard` and live PostgreSQL `Membership` checks.
  - Added three workspace roles (`OWNER`, `EDITOR`, `VIEWER`) enforced via centralized policy functions (`api/src/auth/policies.ts`) supporting optional narrower `agentScopes` subsets for Phase 4. Owners manage memberships, invitations, and board deletion; Editors manage boards/tasks/imports; Viewers have read-only access.
  - Added expiring, single-use, email-bound workspace invitations (`Invitation`), multi-workspace switching, and durable `ActivityEvent` audit logging across board, task, subtask, membership, and invitation mutations.
  - Added API-mode Sign in / Create account screen (`src/board/AuthScreen.tsx`), sidebar workspace switcher & Sign out (`src/board/BoardList.tsx`), and **Workspace & access** modal (`src/board/WorkspacePanel.tsx`) with Members, Activity, and Join/Create tabs while keeping local browser-storage mode 100% unchanged.
- **Files or modules to review**:
  - Schema & seed: `api/prisma/schema.prisma`, `api/prisma/migrations/20261230203000_phase2_identity_access/migration.sql`, `api/prisma/seed.ts`, `.env.example`
  - Shared contracts: `shared/contracts.ts`
  - Backend auth, policies, workspaces, activity: `api/src/auth/crypto.util.ts`, `api/src/auth/policies.ts`, `api/src/auth/session-auth.guard.ts`, `api/src/auth/auth.service.ts`, `api/src/auth/auth.controller.ts`, `api/src/auth/auth.module.ts`, `api/src/workspaces/workspaces.service.ts`, `api/src/workspaces/workspaces.controller.ts`, `api/src/workspaces/workspaces.module.ts`, `api/src/activity/activity.service.ts`, `api/src/activity/activity.module.ts`
  - Protected board/task modules: `api/src/boards/boards.service.ts`, `api/src/boards/boards.controller.ts`, `api/src/tasks/tasks.service.ts`, `api/src/tasks/tasks.controller.ts`, `api/src/app.module.ts`
  - Frontend auth & role UI: `src/board/storeTypes.ts`, `src/board/apiClient.ts`, `src/board/apiStorage.ts`, `src/board/AuthScreen.tsx`, `src/board/WorkspacePanel.tsx`, `src/board/WorkspaceProvider.tsx`, `src/board/BoardList.tsx`, `src/board/BoardView.tsx`, `src/board/BoardDialog.tsx`, `src/board/Columns.tsx`, `src/board/TaskDetails.tsx`, `src/board/useBoardDialog.ts`, `src/board/board.css`
  - Tests: `api/test/identity-and-access.integration.spec.ts`, `api/test/boards-and-tasks.integration.spec.ts`, `tests/unit/apiStorage.test.ts`, `tests/browser/api-persistence.spec.ts`
- **Setup, migration and run commands**:
  - `npm run db:up`
  - `npm run api:generate`
  - `npm run api:migrate`
  - `npm run api:seed` (ensures dev demo accounts `alice@folio.local` and `bob@folio.local`, password `demo-password-123`)
  - `npm run api:dev` (Terminal 1: NestJS API on `http://127.0.0.1:4000`)
  - `$env:NEXT_PUBLIC_API_URL="http://127.0.0.1:4000"; npm run dev` (Terminal 2: open `http://127.0.0.1:3000` so host matches API for `SameSite=Lax` cookies)
- **Automated checks and results**:
  - `npm run lint` — PASS (0 warnings)
  - `npm run typecheck` — PASS
  - `npm test` — PASS (4 files, 19 tests)
  - `npm run api:typecheck` & `npm run api:build` — PASS
  - `npm run api:test` — PASS (2 files, 10 tests: Phase 1 concurrency/persistence + Phase 2 auth, RBAC, cross-workspace 404 isolation, immediate membership revocation, expired/reused/revoked/wrong-email invitations, agent scope narrowing, and activity logging)
  - `npm run build` — PASS
  - `npm run test:e2e:api` — PASS (3/3 Playwright tests including two-user invitation, editor edits/moves, activity log inspection, and viewer downgrade across independent browser contexts)
  - `npm run test:e2e -- --project=chromium` — PASS (40/40 local-mode tests, 3 API tests skipped)
- **Live integrations verified, simulated or unavailable**:
  - Verified live: PostgreSQL `User`/`Session`/`Membership`/`Invitation`/`ActivityEvent` tables, `HttpOnly` cookie session flow across Chromium browser contexts, NestJS policy enforcement.
  - Not run in this session: Firefox and WebKit Playwright projects.
  - No external email delivery yet (invitations surface a one-time token in the UI for local sharing; Phase 10 keeps outbound email disabled for demo visitors).
- **One design decision and its trade-off**:
  - **Opaque database-backed sessions + live `Membership` lookup returning `404 Not Found` for non-members** instead of stateless JWTs with embedded roles. Revoking a user's membership or logging out takes effect on the very next HTTP request with zero token-expiry drift, and returning `404` (rather than `403`) when a caller lacks membership in a resource's workspace prevents ID enumeration across workspaces. Trade-off: each API request performs a fast indexed lookup on `Session` and `Membership` in PostgreSQL (easily cached later if scale ever demands it, while guaranteeing strict correctness now).
- **Manual demo steps**:
  1. Run `npm run db:up`, `npm run api:migrate`, `npm run api:seed`, `npm run api:dev`, and start Next.js on `http://127.0.0.1:3000` with `NEXT_PUBLIC_API_URL=http://127.0.0.1:4000`.
  2. Sign in as `alice@folio.local` (`demo-password-123`) in Window 1 and open **Workspace & access -> Members** to invite `bob@folio.local` as **Editor**; copy the generated one-time invitation token.
  3. Open an incognito window (Window 2), sign in as `bob@folio.local` (`demo-password-123`), open **Workspace & access -> Join / Create**, and paste the token to join Alice's workspace.
  4. As Bob, edit and move a task on Alice's shared board; reload Window 1 and open **Workspace & access -> Activity** to confirm Bob's email, action, and timestamp are recorded.
  5. Change Bob's role to **Viewer** (or click **Revoke**) in Window 1, then reload Window 2 to see read-only mode (or immediate loss of access).
- **Remaining issues and next phase**:
  - Firefox and WebKit Playwright suites not run locally.
  - Next phase: **Phase 3 — AI task refinement and specification import** (server-side model adapter with Zod structured outputs, deterministic stub, **Refine with AI**, and **Create board from brief** using `fixtures/companylens-brief.md`).

### Phase 3 — AI task refinement and specification import
- **Outcome and user-visible changes**:
  - Added database support for persisted `Task.acceptanceCriteria`, relational `TaskDependency` edges (`taskId -> dependsOnTaskId`), and durable `AiRun` telemetry (`operation`, `provider`, `model`, `promptVersion`, `status`, `latencyMs`, `inputTokens`, `outputTokens`, `estimatedCostUsd`, `metrics`).
  - Added a thin server-side AI model adapter (`AiModelProvider`) with a deterministic local/CI stub (`StubAiProvider`) and an OpenAI-compatible JSON structured-output provider (`OpenAiModelProvider`), enforcing Zod schema validation, timeouts (`AI_TIMEOUT_MS`), explicit retries (`AI_MAX_RETRIES`), input size caps (`50,000` chars), and per-user hourly usage caps (`AI_MAX_RUNS_PER_USER_PER_HOUR`, returning `429`).
  - Added **Refine with AI** inside `TaskDetails` (`POST /tasks/:taskId/refine`): renders a field-level accept/reject diff for description, each proposed subtask, and each proposed acceptance criterion without mutating the task until the user clicks **Apply selected changes**. Also renders persisted `acceptanceCriteria` and resolved `Depends on` task links on cards.
  - Added **Create board from brief** (`+ From brief` in the sidebar and Board actions): accepts pasted Markdown or `.md`/`.txt` file upload (50 KB limit), parses headings into stable `sourceIds` (`shared/brief-validation.ts`), generates structured draft cards with `draftId`, `sourceIds`, `dependsOn`, `inferred`, and duplicate flags, re-runs unknown-dependency and cycle validation live on every card removal or dependency edit, and commits approved cards + dependencies in one idempotent PostgreSQL transaction (`POST /ai/brief/commit`).
  - Also improved local dev ergonomics: replaced `tsx watch` with `api/scripts/dev.mjs` (`tsc --watch` + `node --watch`) so NestJS `emitDecoratorMetadata` works identically in dev and prod, added `npm run dev:api` (`scripts/dev-api.mjs`), allowed localhost/127.0.0.1 dev ports in CORS, and surfaced a clear error if a browser drops the session cookie on login.
- **Files or modules to review**:
  - Schema & migration: `api/prisma/schema.prisma`, `api/prisma/migrations/20261230220000_phase3_ai_refinement_brief/migration.sql`, `.env.example`
  - Shared contracts & deterministic parser/validator: `shared/contracts.ts`, `shared/brief-validation.ts`
  - Backend AI & task serialization: `api/src/ai/ai-provider.interface.ts`, `api/src/ai/stub-ai.provider.ts`, `api/src/ai/openai-ai.provider.ts`, `api/src/ai/ai.service.ts`, `api/src/ai/ai.controller.ts`, `api/src/ai/ai.module.ts`, `api/src/app.module.ts`, `api/src/boards/board-mapper.ts`, `api/src/tasks/tasks.service.ts`, `api/src/main.ts`, `api/scripts/dev.mjs`
  - Frontend AI UI & dev helper: `src/board/model.ts`, `src/board/storeTypes.ts`, `src/board/apiClient.ts`, `src/board/apiStorage.ts`, `src/board/TaskDetails.tsx`, `src/board/BriefImportPanel.tsx`, `src/board/BoardDialog.tsx`, `src/board/BoardList.tsx`, `src/board/useBoardDialog.ts`, `src/board/board.css`, `scripts/dev-api.mjs`
  - Tests: `tests/unit/briefValidation.test.ts`, `tests/unit/apiStorage.test.ts`, `api/test/ai-refinement-and-brief.integration.spec.ts`, `tests/browser/api-persistence.spec.ts`
- **Setup, migration and run commands**:
  - `npm run db:up`
  - `npm run api:migrate`
  - `npm run api:generate`
  - `npm run api:dev` (Terminal 1: NestJS API on `http://127.0.0.1:4000`, defaults to deterministic `AI_PROVIDER=stub`; set `AI_PROVIDER=openai` + `OPENAI_API_KEY` to use a live provider)
  - `npm run dev:api` (Terminal 2: Next.js on `http://127.0.0.1:3000` wired to `http://127.0.0.1:4000`)
- **Automated checks and results**:
  - `npm run lint` — PASS (0 warnings)
  - `npm run typecheck` — PASS
  - `npm test` — PASS (5 files, 24 tests including `tests/unit/briefValidation.test.ts` on `fixtures/companylens-brief.md`, cycle detection, card-removal unknown dependency checks, coverage metrics, and duplicate detection)
  - `npm run api:typecheck` & `npm run api:build` — PASS
  - `npm run api:test` — PASS (3 files, 13 PostgreSQL integration tests including Phase 3 RBAC, scripted invalid-JSON retry recovery, 504 timeout + failed `AiRun` logging, 429 usage cap, CompanyLens 100% section coverage, broken/cyclic dependency 400 rejection, and idempotent transactional brief commit)
  - `npm run build` — PASS
  - `npm run test:e2e:api` — PASS (4/4 Playwright tests including Phase 3 end-to-end task refinement diff accept/reject and CompanyLens brief import with live card-removal dependency repair)
  - `npm run test:e2e -- --project=chromium` — PASS (40/40 local-mode tests, 4 API tests skipped)
- **Live integrations verified, simulated or unavailable**:
  - Verified live: PostgreSQL `Task.acceptanceCriteria`, `TaskDependency`, `AiRun`, `ImportBatch` idempotent brief commit, Zod structured-output validation, retry & timeout handling, and Chromium E2E flows.
  - Simulated / deterministic in local & CI runs: `StubAiProvider` (`AI_PROVIDER=stub`) exercises the full `AiModelProvider` interface, Zod schema validation, retry loop, timeout handling, and `AiRun` recording with zero external spend; `OpenAiModelProvider` is wired behind the same interface for optional live runs when `AI_PROVIDER=openai` and `OPENAI_API_KEY` are set.
  - Not run in this session: Firefox and WebKit Playwright projects, live paid OpenAI API calls.
- **One design decision and its trade-off**:
  - **Shared pure brief parser + dependency graph validator (`shared/brief-validation.ts`) executed both client-side and authoritatively on the server**, rather than trusting LLM-generated `dependsOn` links or relying solely on browser checks. Running Kahn's algorithm + cycle path tracing in shared code gives instant live feedback in `BriefImportPanel` the moment a user deletes a prerequisite card, while re-running the exact same validator inside `AiService.commitBriefBoard` guarantees no cyclic or dangling `TaskDependency` row can ever be committed to PostgreSQL. Trade-off: any future validation rule lives in `shared/` and must stay pure TypeScript with zero Node/DOM dependencies so both Next.js and NestJS can bundle it cleanly.
- **Manual demo steps**:
  1. Start `npm run api:dev` and `npm run dev:api`, open `http://127.0.0.1:3000`, and sign in as `alice@folio.local` (`demo-password-123`).
  2. Click any task card, optionally enter a refinement focus, click **Refine with AI**, uncheck one proposed subtask or criterion, and click **Apply selected changes** — reload to confirm only your accepted changes persisted.
  3. Click **+ From brief** in the sidebar, upload `fixtures/companylens-brief.md` (or paste its Markdown), and click **Generate draft board** — inspect the `4/4 sections covered (100%)` telemetry bar and source badges.
  4. Click **Remove card** on `Deliver Company profile` to see the live validation banner block commit (`depends on missing task "draft-2"`), then click `×` on the broken `draft-2 (missing)` pill under `Deliver Filing timeline` (or click **Back to brief** and regenerate all 4 cards) and click **Create board** — reload and open `Deliver Filing timeline` to confirm persisted acceptance criteria and `Depends on` links.
- **Remaining issues and next phase**:
  - Firefox and WebKit Playwright suites not run locally; live OpenAI provider not invoked (no API key configured in local `.env`).
  - Next phase: **Phase 4 — Standard MCP for coding agents** (`mcp/` stdio server using the official TypeScript MCP SDK, scoped revocable `AgentToken`s, `get_next_task`, atomic `claim_task`, `submit_for_review`, and strict backend human-review boundary blocking agents from moving tasks to `DONE`).

### Phase 4 — Standard MCP for coding agents
- **Outcome and user-visible changes**:
  - Added database support for `TaskPriority` (`LOW`, `MEDIUM`, `HIGH`, `URGENT`), task assignment/claim tracking (`assigneeType`, `assigneeId`, `assigneeLabel`, `claimedAt`), structured `TaskComment` records (human & agent attribution + JSON metadata), and workspace-scoped revocable Personal/Agent Access Tokens (`AgentToken` with SHA-256 `tokenHash`, `tokenPrefix`, `scopes`, `expiresAt`, `revokedAt`, `lastUsedAt`).
  - Extended `SessionAuthGuard` and centralized `AccessPolicyService` (`api/src/auth/policies.ts`) to authenticate `Authorization: Bearer folio_pat_...` agent tokens alongside `kanban_session` human cookies, narrow permissions to the intersection of the issuing user's live workspace role and the token's granted scopes, enforce cross-workspace `404` isolation, prevent agent tokens from minting new tokens (`assertHumanActor`), and enforce the **human-review boundary** (`assertColumnTransitionAllowed`) so no agent token can create, update, or move a task into a `DONE` column (`403 Forbidden`).
  - Implemented Phase 4 backend task workflow endpoints (`api/src/tasks/tasks.service.ts`, `api/src/tasks/tasks.controller.ts`): `GET /tasks/:taskId`, `GET /tasks/:taskId/dependencies`, deterministic SQL `GET /boards/:boardId/next-task` (`URGENT > HIGH > MEDIUM > LOW`, column order, task order, ID; excludes archived, assigned, `IN_PROGRESS`/`REVIEW`/`DONE`, and dependency-blocked tasks), atomic transactional `POST /tasks/:taskId/claim` (locks board row, re-verifies eligibility and incomplete blockers, assigns caller, moves to `IN_PROGRESS`), `GET/POST /tasks/:taskId/comments`, and `POST /tasks/:taskId/submit-for-review` (moves card to `REVIEW` — auto-creating a `Review` column if absent — and posts structured summary/tests/evidence comment).
  - Created the standalone `mcp/` stdio server (`@modelcontextprotocol/sdk`, `StdioServerTransport`, diagnostics strictly on `stderr`, never `stdout`) exposing all 11 coding-agent tools: `list_boards`, `get_board`, `get_task`, `get_task_dependencies`, `get_next_task`, `claim_task`, `add_comment`, `submit_for_review`, `create_task`, `update_task`, and `move_task`.
  - Added an **Agent tokens** tab inside `WorkspacePanel` (mint scoped tokens capped to the user's live role, copy one-time token + ready-to-paste Cursor MCP stdio JSON config snippet, inspect `lastUsedAt`, revoke immediately) and enhanced `TaskDetails` in API mode to show priority/assignee badges, agent/human comments & review evidence, and a quick comment form — keeping local browser-storage mode 100% untouched.
- **Files or modules to review**:
  - Schema & migration: `api/prisma/schema.prisma`, `api/prisma/migrations/20261230233000_phase4_agent_tokens_mcp/migration.sql`, `.env.example`, `package.json`
  - Shared contracts: `shared/contracts.ts`
  - Backend auth, tokens, workflow & audit: `api/src/auth/policies.ts`, `api/src/auth/session-auth.guard.ts`, `api/src/activity/activity.service.ts`, `api/src/boards/board-mapper.ts`, `api/src/workspaces/workspaces.service.ts`, `api/src/workspaces/workspaces.controller.ts`, `api/src/tasks/tasks.service.ts`, `api/src/tasks/tasks.controller.ts`
  - Standalone MCP stdio server: `mcp/package.json`, `mcp/tsconfig.json`, `mcp/vitest.config.ts`, `mcp/src/api-client.ts`, `mcp/src/server.ts`, `mcp/src/index.ts`
  - Frontend integration: `src/board/model.ts`, `src/board/apiClient.ts`, `src/board/WorkspacePanel.tsx`, `src/board/TaskDetails.tsx`, `src/board/board.css`
  - Tests: `api/test/agent-tokens-and-mcp-api.integration.spec.ts`, `mcp/test/mcp-server.integration.spec.ts`, `tests/unit/apiStorage.test.ts`
- **Setup, migration and run commands**:
  - `npm run db:up`
  - `npm run api:migrate`
  - `npm run api:build`
  - `npm run mcp:install`
  - `npm run mcp:build`
  - `npm run api:dev` (Terminal 1: NestJS API on `http://127.0.0.1:4000`)
  - `npm run dev:api` (Terminal 2: Next.js on `http://127.0.0.1:3000` to mint a scoped `folio_pat_...` token in **Workspace & access -> Agent tokens**)
  - Configure Cursor / Claude / Codex with `mcp/dist/index.js` over stdio (`KANBAN_API_URL=http://127.0.0.1:4000`, `KANBAN_AGENT_TOKEN=folio_pat_...`)
- **Automated checks and results**:
  - `npm run lint` — PASS (0 warnings)
  - `npm run typecheck` — PASS
  - `npm test` — PASS (5 files, 24 tests)
  - `npm run api:typecheck` & `npm run api:build` — PASS
  - `npm run api:test` — PASS (4 files, 15 PostgreSQL integration tests including Phase 4 scoped tokens, viewer scope capping, cross-workspace `404` isolation, immediate revocation, deterministic `get_next_task`, racing `claim_task` (`[200, 409]`), `submit_for_review`, and `403` human-review boundary across `moveTask`/`updateTask`/`createTask`)
  - `npm run mcp:typecheck` & `npm run mcp:build` — PASS
  - `npm run mcp:test` — PASS (1 file, 2 end-to-end live stdio MCP client/server integration tests with zero browser open: verifies all 11 registered tools, full autonomous `list_boards -> get_next_task -> claim_task -> add_comment -> submit_for_review` loop, concurrent racing `claim_task` across two MCP stdio clients, `403` human-review boundary on `DONE`, read-only token rejection, immediate revocation `401`, and strict JSON-RPC `stdout` cleanliness)
  - `npm run build` — PASS
  - `npm run test:e2e:api` — PASS (4/4 Playwright tests)
  - `npm run test:e2e -- --project=chromium` — PASS (40/40 local-mode tests, 4 API tests skipped)
- **Live integrations verified, simulated or unavailable**:
  - Verified live: PostgreSQL `AgentToken`/`TaskComment`/`TaskPriority` tables, NestJS Bearer-token + cookie dual auth, real compiled `mcp/dist/index.js` child process over `StdioClientTransport` talking to a live NestJS HTTP server + PostgreSQL with no browser open, and Chromium E2E suites.
  - Not run in this session: Firefox and WebKit Playwright projects.
- **One design decision and its trade-off**:
  - **Enforcing the human-review boundary (`DONE` column prohibition) and live role intersection centrally in backend policies (`api/src/auth/policies.ts`) rather than only inside MCP tool handlers**: even if a buggy agent or custom HTTP client calls `POST /tasks/:id/move`, `PATCH /tasks/:id`, or `POST /boards/:id/tasks` directly with a valid `task:write` agent token, the API rejects any transition into `WorkflowCategory.DONE` with `403 Forbidden`, and revoking either the `AgentToken` or the issuing user's workspace `Membership` takes effect on the very next request. Trade-off: `mcp/` remains a thin, stateless protocol adapter that depends on the NestJS API being reachable, and every agent request performs an indexed token + membership lookup in PostgreSQL.
- **Manual demo steps**:
  1. Start `npm run api:dev` and `npm run dev:api`, open `http://127.0.0.1:3000`, and sign in as `alice@folio.local` (`demo-password-123`).
  2. Open **Workspace & access -> Agent tokens**, mint a token (e.g. `Cursor Coding Agent`), and copy the one-time `folio_pat_...` token and the generated Cursor MCP stdio JSON config snippet into `.cursor/mcp.json`.
  3. Close the browser completely (or leave it open to observe afterwards) and instruct your coding agent: *"Use agentlane-kanban MCP tools to find the next unblocked task, claim it, add a progress comment, and submit it for human review."*
  4. Re-open the browser (or reload) and click the task in **Review**: confirm the agent assignee badge, structured review comment with tests/evidence, and `Activity` log entries, then drag the card into **Done** as the human reviewer.
- **Remaining issues and next phase**:
  - Firefox and WebKit Playwright suites not run locally.
  - **Release 1 (Phases 1–4) is now complete.** Next phase: **Phase 5 — Real-time collaboration with Socket.IO** (instant multi-tab/multi-user/agent-to-browser board synchronization, authenticated workspace/board rooms, and live reconnect recovery).

### Phase 5 — Real-time collaboration with Socket.IO
- **Outcome and user-visible changes**:
  - Added a NestJS Socket.IO gateway (`api/src/realtime/realtime.gateway.ts`, `realtime.service.ts`, `realtime.module.ts`) sharing the exact same credential verifier (`authenticateCredentials` in `api/src/auth/session-auth.guard.ts`) and CORS policy (`api/src/realtime/cors.util.ts`) as the REST API.
  - Every Socket.IO handshake is authenticated against live PostgreSQL `Session` cookies (`kanban_session`) or `Authorization: Bearer folio_pat_...` agent tokens before connecting; `board:subscribe` and `workspace:subscribe` enforce per-board/per-workspace `AccessPolicyService` checks (`404` on non-member IDs).
  - Wired **persist-before-emit** across `BoardsService`, `TasksService`, and `AiService`: `ActivityService.record` persists and returns the `ActivityEvent` inside each PostgreSQL transaction, and `RealtimeService.emitBoardEvent` emits `{ eventId, workspaceId, boardId, boardRevision, action, actorType, actorLabel, createdAt, payload }` ONLY after the transaction commits.
  - Added **immediate subscription revocation** in `WorkspacesService`: removing a member immediately evicts all of that user's open sockets from `workspace:${id}` and every `board:${id}` room in that workspace and emits `access:revoked` (`membership_removed`); role changes emit `access:revoked` (`role_changed`) so downgraded viewers switch to read-only immediately; revoking an `AgentToken` disconnects any sockets bound to that token.
  - Integrated `socket.io-client` into `ApiWorkspaceStore` (`src/board/apiStorage.ts`) with duplicate `eventId` filtering, stale/older `boardRevision` rejection, automatic REST `getBoard` refetch on revision gaps, full workspace resync on Socket.IO reconnect, and seamless **REST-only fallback** when sockets are unavailable.
  - Added a live **Board activity** panel (`src/board/ActivityPanel.tsx`, opened from the API-mode header **Activity** button or **Board actions**) with All / Humans / Agents filters and explicit `human` vs `agent` badges, live incoming comments inside `TaskDetails`, and a subtle `Live` / `Connecting…` / `REST mode` status indicator in API mode while keeping local browser-storage mode 100% untouched.
- **Files or modules to review**:
  - Shared real-time contracts: `shared/contracts.ts`
  - Backend Socket.IO & persist-before-emit: `api/src/auth/session-auth.guard.ts`, `api/src/activity/activity.service.ts`, `api/src/realtime/cors.util.ts`, `api/src/realtime/realtime.service.ts`, `api/src/realtime/realtime.gateway.ts`, `api/src/realtime/realtime.module.ts`, `api/src/app.module.ts`, `api/src/main.ts`, `api/src/boards/boards.service.ts`, `api/src/tasks/tasks.service.ts`, `api/src/ai/ai.service.ts`, `api/src/workspaces/workspaces.service.ts`
  - Frontend real-time store & live UI: `src/board/storeTypes.ts`, `src/board/apiStorage.ts`, `src/board/WorkspaceProvider.tsx`, `src/board/ActivityPanel.tsx`, `src/board/TaskDetails.tsx`, `src/board/WorkspacePanel.tsx`, `src/board/BoardView.tsx`, `src/board/BoardDialog.tsx`, `src/board/useBoardDialog.ts`, `src/board/board.css`
  - Tests: `api/test/realtime-collaboration.integration.spec.ts`, `tests/unit/apiStorage.test.ts`, `tests/browser/api-persistence.spec.ts`
- **Setup, migration and run commands**:
  - No new database migration required (reuses persisted `ActivityEvent` and `TaskComment` tables).
  - `npm install` and `npm run api:install` (installs `socket.io-client`, `socket.io`, `@nestjs/websockets`, `@nestjs/platform-socket.io`)
  - `npm run api:dev` (Terminal 1: NestJS HTTP + Socket.IO server on `http://127.0.0.1:4000`)
  - `npm run dev:api` (Terminal 2: Next.js on `http://127.0.0.1:3000`)
- **Automated checks and results**:
  - `npm run lint` — PASS (0 warnings)
  - `npm run typecheck` — PASS
  - `npm test` — PASS (5 files, 25 unit tests including Socket.IO reconciliation, duplicate `eventId` dedup, stale revision rejection, gap-triggered REST refetch, and immediate revocation)
  - `npm run api:typecheck` & `npm run api:build` — PASS
  - `npm run api:test` — PASS (5 files, 17 PostgreSQL integration tests including `api/test/realtime-collaboration.integration.spec.ts`: unauthenticated handshake rejection, cross-workspace `404` subscription block, persist-before-emit verification against `ActivityEvent`, human vs agent attribution, role-downgrade notice, and immediate room eviction on membership removal)
  - `npm run mcp:test` — PASS (1 file, 2 live stdio integration tests)
  - `npm run build` — PASS
  - `npm run test:e2e:api` — PASS (5/5 Playwright tests including two-browser live Socket.IO sync, agent claim/review live updates without reload, live Board Activity human/agent filter, and immediate membership revocation across contexts)
  - `npm run test:e2e -- --project=chromium` — PASS (40/40 local-mode tests, 5 API tests skipped)
- **Live integrations verified, simulated or unavailable**:
  - Verified live: NestJS + Socket.IO WebSocket server, cookie & Bearer handshake auth, PostgreSQL persist-before-emit `ActivityEvent` rows, multi-browser live Chromium sync, and agent-to-browser live sync.
  - Not run in this session: Firefox and WebKit Playwright projects.
- **One design decision and its trade-off**:
  - **Single-process in-memory Socket.IO rooms with PostgreSQL persist-before-emit and authoritative REST snapshot reconciliation**: emitting strictly after `prisma.$transaction` commits guarantees zero phantom real-time events and lets every client verify ordering against `Board.revision`, refetching via REST on any gap or reconnect (and degrading cleanly to REST-only if WebSockets are blocked). Trade-off: horizontal scaling across multiple API processes later will require plugging in the Socket.IO Redis adapter (which fits cleanly into `RealtimeGateway` without changing any client contract or room authorization logic).
- **Manual demo steps**:
  1. Start `npm run api:dev` and `npm run dev:api`, open `http://127.0.0.1:3000` in two browser windows signed in as `alice@folio.local` and `bob@folio.local` on the same shared board; verify both show the green `Live` indicator.
  2. Create, edit, or drag a card in Window 1 and watch Window 2 update instantaneously without reloading.
  3. Run an MCP coding agent (or `POST /tasks/:id/claim` + `/submit-for-review` with an agent token) and watch the card move to **Review** live in both browsers; click **Activity** in the header and toggle **All / Humans / Agents** to inspect live attribution.
  4. Revoke Bob's membership in Alice's **Workspace & access** panel and watch Bob's window drop the workspace immediately without a refresh.
- **Remaining issues and next phase**:
  - Firefox and WebKit Playwright suites not run locally.
  - Next phase: **Phase 6 — Project memory with RAG** (`Document`, `DocumentSection`, `DocumentChunk` with `tsvector` + `pgvector`, workspace/board-scoped hybrid retrieval, **Ask this board** with server-constructed citations and abstention, and `search_project_knowledge` in `mcp/`).

### Phase 6 — Project memory with RAG
- **Outcome and user-visible changes**:
  - Added versioned `Document`, `DocumentSection`, and `DocumentChunk` PostgreSQL tables (`api/prisma/migrations/20261231001500_phase6_project_memory_rag/migration.sql`) with `DocumentVisibility` (`BOARD`, `WORKSPACE`, `PRIVATE`), `DocumentSourceType` (`MARKDOWN`, `BRIEF`, `ADR`, `NOTES`), `contentHash`, `embeddingModel`, `tsvector` (`searchVector` with GIN index), and `pgvector` (`embedding vector(256)` with HNSW cosine index + composite `(workspaceId, boardId, visibility)` pre-filter index).
  - Implemented heading-aligned Markdown parsing & incremental chunking (`shared/knowledge-chunking.ts` + `api/src/knowledge/knowledge.service.ts`): splits Markdown along headings with stable `#anchor` slugs, tracks section paths, reuses existing embeddings when `(contentHash, embeddingModel)` is unchanged on edit/re-index, and removes superseded/deleted sections and chunks inside the same transaction.
  - Added `EmbeddingProvider` (`api/src/knowledge/embedding-provider.ts`) with a deterministic zero-cost `LocalSemanticEmbeddingProvider` (`local-semantic-256-v1`, combining tokens, stems, char 3-grams, and semantic concept clusters) and optional `OpenAiEmbeddingProvider` (`EMBEDDING_PROVIDER=openai`).
  - Implemented strict authorization-first hybrid retrieval (`POST /boards/:boardId/knowledge/search`): SQL pre-filters every chunk by `workspaceId`, `boardId` (including `WORKSPACE`-scoped docs in the same workspace), and `visibility` (`PRIVATE` visible only to its author) before scoring; fuses PostgreSQL `tsvector` full-text search and `pgvector` cosine similarity via Reciprocal Rank Fusion (`RRF_K = 40`) and returns server-constructed document citations (`#doc-<id>#<anchor>`).
  - Separated exact SQL board-state queries from semantic retrieval in **Ask this board** (`POST /boards/:boardId/knowledge/ask`): questions about counts, statuses, assignees, priorities, deadlines, or dependencies query live PostgreSQL task tables directly (`route: "sql"`, returning `#task-<id>` citations), while architectural/"why" questions run hybrid RAG (`route: "rag"` / `"hybrid"`); ungrounded questions strictly abstain (`abstained: true`, `citations: []`) instead of guessing. Every ask request logs telemetry to `AiRun` (`operation: "ask_board"`).
  - Added the **Ask this board** dialog (`src/board/AskBoardPanel.tsx`, opened via the API-mode **Ask AI** header button or **Board actions**) with an **Ask** tab (suggested prompts, `Exact SQL` / `Hybrid RAG` / `Abstained` badges, clickable task citations that jump into `View task`, and clickable document citations that highlight the source doc) and a **Knowledge docs** tab (upload/paste/edit/re-index/delete Markdown docs with visibility selector). Committed briefs in `BriefImportPanel` also auto-index as board knowledge docs.
  - Exposed `search_project_knowledge` (12th tool) in the standalone stdio MCP server (`mcp/src/server.ts`, `mcp/src/api-client.ts`), respecting the same scoped `AgentToken` permissions and board/visibility filters.
  - Also exposed `resolveId` on `BoardStore`/`ApiWorkspaceStore` and wired it into `BoardDialog` so opening a newly created optimistic task immediately stays bound after its temporary ID swaps to the server UUID.
- **Files or modules to review**:
  - Prisma schema & pgvector migration: `api/prisma/schema.prisma`, `api/prisma/migrations/20261231001500_phase6_project_memory_rag/migration.sql`
  - Shared chunking & contracts: `shared/knowledge-chunking.ts`, `shared/contracts.ts`
  - Backend Knowledge module & embeddings: `api/src/knowledge/embedding-provider.ts`, `api/src/knowledge/knowledge.service.ts`, `api/src/knowledge/knowledge.controller.ts`, `api/src/knowledge/knowledge.module.ts`, `api/src/app.module.ts`, `api/src/activity/activity.service.ts`, `api/src/ai/ai.service.ts`, `.env.example`
  - MCP server: `mcp/src/api-client.ts`, `mcp/src/server.ts`
  - Frontend UI & store: `src/board/AskBoardPanel.tsx`, `src/board/apiClient.ts`, `src/board/BriefImportPanel.tsx`, `src/board/storeTypes.ts`, `src/board/apiStorage.ts`, `src/board/useBoardDialog.ts`, `src/board/BoardDialog.tsx`, `src/board/BoardView.tsx`, `src/board/board.css`
  - Tests: `tests/unit/knowledgeChunking.test.ts`, `api/test/project-memory-rag.integration.spec.ts`, `mcp/test/mcp-server.integration.spec.ts`, `tests/browser/api-persistence.spec.ts`
- **Setup, migration and run commands**:
  - `npm run db:up`
  - `npm run api:migrate` (enables `pgvector` extension and creates `Document`, `DocumentSection`, `DocumentChunk` tables + GIN/HNSW indexes)
  - `npm run api:build` and `npm run mcp:build`
  - `npm run api:dev` (Terminal 1: NestJS API on `http://127.0.0.1:4000`)
  - `npm run dev:api` (Terminal 2: Next.js on `http://127.0.0.1:3000`)
  - Optional: set `EMBEDDING_PROVIDER=openai` and `OPENAI_API_KEY=...` in `api/.env` for OpenAI embeddings (`dimensions: 256`); defaults cleanly to deterministic `local-semantic-256-v1`.
- **Automated checks and results**:
  - `npm run api:typecheck` & `npm run api:build` — PASS
  - `npm run api:test` — PASS (6 files, 19 PostgreSQL integration tests including `api/test/project-memory-rag.integration.spec.ts`: incremental chunk reuse & deleted/superseded cleanup, cross-workspace `404` & cross-board isolation, `WORKSPACE` sharing, `PRIVATE` author-only isolation, hybrid FTS+pgvector vs keyword-only FTS benchmark on `fixtures/companylens-brief.md` showing higher paraphrase recall, exact SQL vs RAG routing, server-constructed citations, and strict abstention on missing evidence)
  - `npm run mcp:typecheck` & `npm run mcp:build` — PASS
  - `npm run mcp:test` — PASS (1 file, 2 live stdio integration tests verifying all 12 tools including `search_project_knowledge`)
  - `npm run lint` — PASS (0 warnings)
  - `npm run typecheck` — PASS
  - `npm test` — PASS (6 files, 27 unit tests including `tests/unit/knowledgeChunking.test.ts`)
  - `npm run build` — PASS
  - `npm run test:e2e:api` — PASS (6/6 Playwright tests including Phase 6 end-to-end doc indexing, exact SQL ask with clickable task citation, hybrid RAG ask with document citation, and abstention)
  - `npm run test:e2e -- --project=chromium` — PASS (40/40 local-mode tests, 6 API tests skipped)
- **Live integrations verified, simulated or unavailable**:
  - Verified live: PostgreSQL 16 `pgvector` HNSW cosine similarity + `tsvector` GIN full-text search, NestJS `KnowledgeModule`, live stdio MCP `search_project_knowledge`, and Chromium Playwright E2E suites.
  - Simulated / offline-safe by default: `local-semantic-256-v1` deterministic embedding provider runs without external API keys (`OpenAiEmbeddingProvider` available via `EMBEDDING_PROVIDER=openai`).
  - Not run in this session: Firefox and WebKit Playwright projects.
- **One design decision and its trade-off**:
  - **256-dimensional `pgvector` column + deterministic local semantic embedder (`local-semantic-256-v1`) alongside optional OpenAI `dimensions: 256` embeddings, combined with explicit SQL-first routing for operational questions**: keeps the schema fixed-width (`vector(256)`), allows the hybrid-vs-keyword benchmark and CI integration tests to run deterministically with zero external network/API costs, and prevents the LLM/RAG layer from ever hallucinating live task counts or statuses. Trade-off: switching between `local-semantic-256-v1` and `openai` embeddings later requires re-indexing documents (handled automatically by the `(contentHash, embeddingModel)` mismatch check in `KnowledgeService`), and the heuristic SQL/RAG router handles common operational patterns rather than arbitrary ad-hoc SQL joins.
- **Manual demo steps**:
  1. Start `npm run api:dev` and `npm run dev:api`, open `http://127.0.0.1:3000`, sign in as `alice@folio.local` (`demo-password-123`), and select a board (or create one via **+ From brief** with `fixtures/companylens-brief.md`, which auto-indexes the brief).
  2. Click **Ask AI** in the header, switch to **Knowledge docs**, and index an architecture note (or verify the auto-indexed brief is listed with chunk count and version).
  3. Switch back to **Ask** and run:
     - *"How many tasks are in each column?"* -> verify `Exact SQL` route badge and clickable `#task-...` citation buttons that open the task dialog.
     - *"Why did we choose PostgreSQL?"* -> verify `Hybrid RAG` route badge, grounded answer, and clickable `#doc-...` citation that highlights the source document.
     - *"What is our quarterly cloud billing budget for Kubernetes?"* -> verify `Abstained` badge with zero fabricated claims or citations.
  4. From a coding agent connected via `mcp/`, call `search_project_knowledge` with `boardId` and `query` to retrieve scoped citations directly over stdio.
- **Remaining issues and next phase**:
  - Firefox and WebKit Playwright suites not run locally.
  - Next phase: **Phase 7 — Optional WebMCP browser tools** (progressive enhancement exposing interactive browser-side read/propose/navigate tools via `navigator.modelContext` when supported, without ever replacing backend auth or the stdio MCP server).

### Phase 7 — Optional WebMCP browser tools
- **Outcome and user-visible changes**:
  - Verified Chrome's late-2026 WebMCP specification (`document.modelContext.registerTool(tool, { signal })` with `AbortSignal`-based unregistration, `waitForToolsUntil`, `outputSchema`, and the W3C WebML CG `window.toolManager` draft; `provideContext()`, `clearContext()`, and `unregisterTool()` removed in Chrome 147–148).
  - Added ordinary, keyboard-accessible React board filter & highlight controls (`src/board/boardFilter.ts`, `src/board/BoardFilterBar.tsx`, wired into `src/board/BoardView.tsx`, `src/board/Columns.tsx`, and **Board actions -> Filter & highlight tasks** in `src/board/BoardDialog.tsx`) so all users can filter by text query, column, priority, or blocked state and clear highlights while keeping the default unfiltered board screenshot 100% pixel-identical.
  - Implemented feature-detected, strictly client-side WebMCP tool registration (`src/board/webmcp.ts`, `useWebMcpBoardTools`) with zero SSR hydration mismatch (`detectWebMcpHost` prioritizes `document.modelContext`, then `window.toolManager`, then legacy `navigator.modelContext`, and acts as a clean no-op when absent).
  - Registered 4 board-scoped tools wrapping ordinary React board controls: `filter_board`, `highlight_tasks`, `open_task` (resolving by task ID, case-insensitive `task.key`, or exact title), and `get_current_selection`. Every tool validates inputs at runtime, honors per-execution `AbortSignal`, and is strictly read/UI-assist (never bypassing backend RBAC or the human-review boundary).
  - Guaranteed deterministic registration cleanup on board switch, sign-out/unmount, and React StrictMode double-mounts via `AbortController` (`{ signal }` + backward-compatible `unregisterTool?.(name)`), plus a spec-faithful `createMockWebMcpHost()` adapter for CI and automated tests.
  - Displayed a subtle `"Browser tools active (4 WebMCP tools via ...)"` note inside **Board actions** only when a WebMCP host is actually detected on the client, and disabled `Refine with AI` in `src/board/TaskDetails.tsx` while a brand-new optimistic task is still awaiting its server-assigned `task.key`.
- **Files or modules to review**:
  - Board filtering & WebMCP adapter: `src/board/boardFilter.ts`, `src/board/BoardFilterBar.tsx`, `src/board/webmcp.ts`
  - Board UI integration: `src/board/BoardView.tsx`, `src/board/Columns.tsx`, `src/board/BoardDialog.tsx`, `src/board/TaskDetails.tsx`, `src/board/board.css`
  - Tests: `tests/unit/webmcp.test.ts`, `tests/browser/webmcp.spec.ts`, `tests/browser/api-persistence.spec.ts`
- **Setup, migration and run commands**:
  - No database migration or backend dependency changes required.
  - `npm test` (unit + SSR + StrictMode/AbortSignal lifecycle tests)
  - `npm run build`
  - `npm run test:e2e -- --project=chromium` (local-mode Chromium + mock `document.modelContext` + axe accessibility + visual snapshot regression)
  - `npm run test:e2e:api` (API-mode Chromium verifying zero tools while signed out, 4 tools on sign-in, `open_task` by server `task.key`, and automatic unregistration on sign-out)
- **Automated checks and results**:
  - `npm run lint` — PASS (0 warnings)
  - `npm run typecheck` — PASS
  - `npm test` — PASS (7 files, 33 unit tests including `tests/unit/webmcp.test.ts`: filter helpers, host detection priority, SSR `renderToString` hydration safety, StrictMode mount/cleanup/remount, Chrome 148+ `AbortSignal`-only hosts, and all 4 tools)
  - `npm run build` — PASS
  - `npm run test:e2e:api` — PASS (7/7 Playwright tests including Phase 7 API-mode auth/sign-out WebMCP lifecycle)
  - `npm run test:e2e -- --project=chromium` — PASS (42/42 local-mode tests including `tests/browser/webmcp.spec.ts` with zero `@axe-core/playwright` violations and pixel-identical visual snapshots; 7 API tests skipped)
- **Live integrations verified, simulated or unavailable**:
  - Verified live: Chromium local & API-mode apps, SSR rendering, axe accessibility checks, and visual snapshot parity.
  - Simulated for CI: `document.modelContext` WebMCP host injected via spec-faithful mock adapter (`createMockWebMcpHost` / `page.addInitScript`) because Chrome's native WebMCP Origin Trial is browser-version/flag-gated.
  - Not run in this session: Firefox and WebKit Playwright projects.
- **One design decision and its trade-off**:
  - **Progressive enhancement strictly inside `useEffect` with `AbortController`-managed registration and read/UI-assist scope only (`filter_board`, `highlight_tasks`, `open_task`, `get_current_selection`)**: keeps SSR output deterministic (zero hydration mismatch), guarantees clean unregistration across React StrictMode remounts, board switches, and sign-out, and ensures browser-side tools can never become a parallel security boundary around backend RBAC or the stdio MCP server. Trade-off: in Phase 7 WebMCP tools focus on navigation, filtering, highlighting, and selection inspection rather than mutating board data directly (write proposals via `preview_board_changes` will attach cleanly in Phase 8 alongside server-validated `SprintProposal` diffs).
- **Manual demo steps**:
  1. Open `http://127.0.0.1:3000` in any standard browser (without WebMCP): verify the board renders with zero console/hydration errors, then click **Board actions (`•••`) -> Filter & highlight tasks** to filter by keyword, column, priority, or blocked state and clear filters.
  2. In a WebMCP-enabled Chrome build (or via DevTools injecting a `document.modelContext` shim): open a board and inspect registered tools (`filter_board`, `highlight_tasks`, `open_task`, `get_current_selection`).
  3. Invoke `filter_board({ query: "onboarding" })`, `highlight_tasks({ taskKeys: [...] })`, `open_task({ taskKey: "..." })`, and `get_current_selection()` to watch the ordinary React filter bar, card highlights, and task dialog update in lockstep; switch boards or sign out to confirm immediate `AbortSignal` cleanup.
- **Remaining issues and next phase**:
  - Firefox and WebKit Playwright suites not run locally.
  - Next phase: **Phase 8 — AI sprint planner and automated summaries** (stored revisioned `SprintProposal` with cycle detection & topological sort, dashed-outline preview cards with per-item rejection, `preview_board_changes` WebMCP tool hook-in, and SQL-computed stand-up/weekly summaries).

### Phase 8 — AI sprint planner and automated summaries
- **Outcome and user-visible changes**:
  - Added versioned PostgreSQL tables `SprintProposal` (`SprintProposalStatus`: `PENDING`, `APPLIED`, `EXPIRED`, `REJECTED`), `BoardSummary` (`BoardSummaryKind`: `STANDUP`, `WEEKLY`), and `SummarySchedule` (`api/prisma/migrations/20261231005000_phase8_sprint_planner_summaries/migration.sql`).
  - Implemented shared pure graph validation (`shared/sprint-planner.ts`: `validateSprintProposal`) with 3-color DFS cycle detection across combined existing + proposed dependencies, deterministic Kahn's topological sort, per-item rejection subset revalidation, and `DONE`-column guardrails.
  - Added NestJS `PlannerModule` (`api/src/planner/planner.service.ts`, `planner.controller.ts`, `summary-scheduler.service.ts`, `planner.module.ts`):
    - **Revisioned Sprint Proposals**: `GET/POST /boards/:boardId/sprint-proposals`, `POST .../validate`, `POST .../apply`, and `POST .../reject`. Proposals store `baseBoardRevision`, scope, 24h expiry, before/after diffs (`create_task`, `move_task`, `update_priority`, `add_dependency`), and `AiRun` telemetry (`operation: "sprint_proposal"`). Applying revalidates the approved subset and atomically bumps `Board.revision` inside **one single `prisma.$transaction`** (rejecting stale revisions or expired proposals with `409 Conflict`, invalid subsets/cycles with `400`, viewer/unauthorized calls with `403`/`404`, and agent `DONE` moves with `403`), records persisted `ActivityEvent` (`sprint.proposal_applied`), and emits Socket.IO real-time updates after commit.
    - **Deterministic Stand-Up & Weekly Summaries**: `GET /boards/:boardId/summaries`, `POST /boards/:boardId/summaries/generate`, and `PATCH /boards/:boardId/summaries/schedule`. Computes all counts (column counts, completed/created/moved-to-review in window, in-progress, blocked, human vs agent activity) and workflow-category state durations (`avgHoursInState`, `maxHoursInState`, `longestStalledTasks`) deterministically in SQL/code from PostgreSQL `Task`, `TaskDependency`, and `ActivityEvent` tables, linked with server-constructed `#task-<id>` citations.
    - **Opt-In Scheduled Summary Worker**: `SummarySchedulerService` is disabled by default (`SUMMARY_SCHEDULER_ENABLED=false`) and runs due per-board `SummarySchedule` digests with `trigger: "scheduled"` and deduplication when opted in.
  - Added **Sprint planner & summaries** UI (`src/board/SprintPlannerPanel.tsx`, opened via API-mode header **Plan** button or **Board actions**) and live **dashed-outline preview cards** (`.card-preview` in `src/board/Columns.tsx`) + **Sprint Preview Banner** in `src/board/BoardView.tsx` with per-item rejection right on the board or inside the diff dialog.
  - Wired the 5th WebMCP browser tool `preview_board_changes` in `src/board/webmcp.ts` (API mode with write access) so browser assistants can trigger or clear non-destructive dashed-outline sprint previews without ever auto-applying mutations.
- **Files or modules to review**:
  - Prisma schema & migration: `api/prisma/schema.prisma`, `api/prisma/migrations/20261231005000_phase8_sprint_planner_summaries/migration.sql`
  - Shared validator & contracts: `shared/sprint-planner.ts`, `shared/contracts.ts`
  - Backend `PlannerModule`: `api/src/planner/planner.service.ts`, `api/src/planner/summary-scheduler.service.ts`, `api/src/planner/planner.controller.ts`, `api/src/planner/planner.module.ts`, `api/src/app.module.ts`, `.env.example`
  - Frontend planner, dashed preview cards & WebMCP hook: `src/board/SprintPlannerPanel.tsx`, `src/board/apiClient.ts`, `src/board/Columns.tsx`, `src/board/BoardView.tsx`, `src/board/BoardDialog.tsx`, `src/board/useBoardDialog.ts`, `src/board/webmcp.ts`, `src/board/board.css`
  - Tests: `tests/unit/sprintPlanner.test.ts`, `api/test/sprint-planner-summaries.integration.spec.ts`, `tests/browser/api-persistence.spec.ts`
- **Setup, migration and run commands**:
  - `npm run db:up`
  - `npm run api:migrate` (creates `SprintProposal`, `BoardSummary`, `SummarySchedule` tables)
  - `npm run api:build`
  - `npm run api:dev` (Terminal 1) and `npm run dev:api` (Terminal 2)
  - Optional opt-in scheduled worker: set `SUMMARY_SCHEDULER_ENABLED=true` in `api/.env` and toggle per-board schedules in **Plan → Summaries**.
- **Automated checks and results**:
  - `npm run api:typecheck` & `npm run api:build` — PASS
  - `npm run api:test` — PASS (7 files, 21 PostgreSQL integration tests including `api/test/sprint-planner-summaries.integration.spec.ts`: proposal generation & topological sort, subset validation & partial transactional apply, stale revision `409` rejection, expired proposal `409` rejection, viewer `403`/outsider `404` RBAC, deterministic stand-up & weekly summaries with state durations & `#task-` citations, and opt-in scheduled worker tick + deduplication)
  - `npm run mcp:test` — PASS (1 file, 2 live stdio integration tests)
  - `npm run lint` — PASS (0 warnings)
  - `npm run typecheck` — PASS
  - `npm test` — PASS (8 files, 36 unit tests including `tests/unit/sprintPlanner.test.ts`)
  - `npm run build` — PASS
  - `npm run test:e2e:api` — PASS (8/8 Playwright tests including WebMCP `preview_board_changes` in Test 7 and Phase 8 dashed preview cards, per-item rejection dependency block, transactional subset apply, reload persistence, and stand-up summary task citation navigation in Test 8)
  - `npm run test:e2e -- --project=chromium` — PASS (42/42 local-mode tests, 8 API tests skipped)
- **Live integrations verified, simulated or unavailable**:
  - Verified live: PostgreSQL `SprintProposal`/`BoardSummary`/`SummarySchedule` tables, atomic transactional apply with `Board.revision` locking, deterministic SQL/activity state duration aggregation, `SummarySchedulerService` tick execution, WebMCP `preview_board_changes`, and Chromium E2E suites.
  - Not run in this session: Firefox and WebKit Playwright projects.
- **One design decision and its trade-off**:
  - **Deterministic code-validated sprint proposal graphs + SQL-computed summary metrics/durations rather than letting an LLM author raw board mutations or summary counts**: guarantees zero circular dependencies, deterministic topological execution order, atomic stale-revision locking (`409` on concurrent edits), and 100% auditable summary numbers tied directly to persisted PostgreSQL rows and `#task-<id>` links. Trade-off: deterministic sprint task templates are concise and structured rather than free-form creative prose (while leaving clean hooks to plug an external LLM into `buildDeterministicSprintItems` later under the exact same Zod/graph validator).
- **Manual demo steps**:
  1. Start `npm run api:dev` and `npm run dev:api`, open `http://127.0.0.1:3000`, sign in as `alice@folio.local` (`demo-password-123`), and open a board.
  2. Click **Plan** in the header, enter a sprint goal (e.g. *"Launch automated billing reconciliation"*), click **Generate sprint plan**, and click **Preview on board** to see dashed-outline proposed cards directly inside the target column.
  3. Click **Reject** on the first proposed card on the board to see the live dependency validation alert block **Apply approved**; open **Review diff**, adjust selections until validation passes, and click **Apply approved** to commit atomically (and reload to confirm persistence).
  4. Open **Plan → Summaries**, click **Generate stand-up (24h)** or **Generate weekly (7d)** to inspect deterministic SQL counts, workflow state durations, and clickable `#task-...` citations, and optionally toggle the opt-in scheduled digest checkboxes.
- **Remaining issues and next phase**:
  - Firefox and WebKit Playwright suites not run locally.
  - **Stage 3 (Release 2: Phases 5–8) is now complete.** Next phase: **Phase 9 — GitHub App integration** (one-repo-per-board GitHub App linking, raw-body HMAC webhook verification, delivery deduplication, PR/commit/check linking by `taskKey`, and optional BullMQ/Redis async diff summarization while keeping `DONE` human-controlled).

### Phase 9 — GitHub App integration
- **Outcome and user-visible changes**:
  - Added PostgreSQL models `GitHubRepoLink` (`boardId @unique`, `repositoryId @unique` — strict one-repo-per-board enforcement), `GitHubWebhookDelivery` (`deliveryId @unique` — atomic delivery deduplication), `GitHubTaskLink` (`GitHubLinkKind`: `PULL_REQUEST`, `COMMIT`, `CHECK_RUN`), and `GitHubDiffJob` (`GitHubDiffJobStatus`: `QUEUED`, `PROCESSING`, `COMPLETED`, `FAILED`), applied via `api/prisma/migrations/20261231011500_phase9_github_integration/migration.sql`.
  - Added optional Redis service (`redis:7-alpine`) under `profiles: ["queue"]` in `docker-compose.yml` and documented `GITHUB_WEBHOOK_SECRET` and `REDIS_URL` in `.env.example`.
  - Added raw-body JSON capture middleware (`api/src/common/raw-body.middleware.ts`) wired into `api/src/main.ts` (`bodyParser: false`) so `POST /webhooks/github` verifies exact raw HTTP request bytes with `crypto.timingSafeEqual` against `X-Hub-Signature-256`.
  - Added shared utilities (`shared/github-utils.ts`): board-scoped `extractTaskKeys(texts, keyPrefix)` and deterministic `summarizeDiffAgainstCriteria(...)` enforcing strict file/byte caps (12 files / 24,000 chars), lockfile/generated/binary filtering, commit SHA attribution, per-criterion `addressed | partial | unverified` checklists, and explicit omitted-file disclosure.
  - Added NestJS `GitHubModule` (`api/src/github/github.service.ts`, `diff-queue.service.ts`, `github.controller.ts`, `github-webhook.controller.ts`, `github.module.ts`):
    - Authenticated board settings & activity routes (`GET/PUT/DELETE /boards/:boardId/github`, `GET /tasks/:taskId/github`, `POST /boards/:boardId/github/jobs/process`) protected by workspace RBAC (`403` for viewers on writes, `404` for non-members) with one-time `webhookSecret` disclosure on link creation/rotation.
    - Unauthenticated webhook receiver (`POST /webhooks/github`) validating repo-to-board mapping (`404` on unknown repo), installation ID match (`403` on mismatch), raw-body HMAC signature (`401` on missing/invalid signature), and atomic delivery deduplication (`status: "duplicate"` on replay).
    - Handles `ping`, `pull_request`, `push`, and `check_run` / `check_suite` events: links PRs/commits/checks by explicit `taskKey`, optionally moves ready non-draft PR tasks into `REVIEW` with live Socket.IO broadcast, **strictly preserves the human-controlled `DONE` boundary** (merged PRs record an audit comment and never auto-move tasks to `DONE`), and enqueues expensive diff summarization off the webhook response path via durable `GitHubDiffJob` rows in `DiffQueueService` (posting audit comments and emitting live updates upon completion).
    - Fixed `ActivityService.record` to persist `actorUserId: null` for `ActorType.SYSTEM` actors (e.g. GitHub App webhooks) so audit logs never violate `ActivityEvent_actorUserId_fkey`.
  - Added frontend **GitHub integration** panel (`src/board/GitHubIntegrationPanel.tsx`, accessible via **Board actions → GitHub integration** in authenticated API mode; local mode untouched) and **GitHub activity** section in `src/board/TaskDetails.tsx` displaying linked PRs, commits, CI checks, and async diff summaries with commit SHA, per-criterion checklist, and explicit omitted-file disclosure.
- **Files or modules to review**:
  - Prisma schema & migration: `api/prisma/schema.prisma`, `api/prisma/migrations/20261231011500_phase9_github_integration/migration.sql`
  - Shared utilities & contracts: `shared/github-utils.ts`, `shared/contracts.ts`
  - Infrastructure & env: `docker-compose.yml`, `.env.example`
  - Backend raw-body middleware & `GitHubModule`: `api/src/common/raw-body.middleware.ts`, `api/src/main.ts`, `api/src/activity/activity.service.ts`, `api/src/github/diff-queue.service.ts`, `api/src/github/github.service.ts`, `api/src/github/github.controller.ts`, `api/src/github/github-webhook.controller.ts`, `api/src/github/github.module.ts`, `api/src/app.module.ts`
  - Frontend integration UI: `src/board/apiClient.ts`, `src/board/GitHubIntegrationPanel.tsx`, `src/board/BoardDialog.tsx`, `src/board/useBoardDialog.ts`, `src/board/TaskDetails.tsx`, `src/board/board.css`
  - Tests: `tests/unit/githubUtils.test.ts`, `api/test/github-integration.integration.spec.ts`, `tests/browser/api-persistence.spec.ts`
- **Setup, migration and run commands**:
  - `npm run db:up` (or `docker compose --profile queue up -d` to include optional Redis)
  - `npm run api:migrate` (creates `GitHubRepoLink`, `GitHubWebhookDelivery`, `GitHubTaskLink`, `GitHubDiffJob`)
  - `npm run api:build`
  - `npm run api:dev` (Terminal 1) and `npm run dev:api` (Terminal 2)
- **Automated checks and results**:
  - `npm run api:typecheck` & `npm run api:build` — PASS
  - `npm run api:test` — PASS (8 files, 24 PostgreSQL integration tests including `api/test/github-integration.integration.spec.ts`: RBAC viewer `403` / outsider `404`, one-repo-per-board `409`, missing/invalid raw-body HMAC `401`, unmapped repo `404`, installation mismatch `403`, delivery replay deduplication, ready PR auto-move to `REVIEW`, `push` commit & `check_run` linking, async diff summary with commit SHA & omitted-file disclosure, and merged PR audit comment without auto-moving to `DONE`)
  - `npm run mcp:test` — PASS (1 file, 2 live stdio integration tests)
  - `npm run lint` — PASS (0 warnings)
  - `npm run typecheck` — PASS
  - `npm test` — PASS (9 files, 39 unit tests including `tests/unit/githubUtils.test.ts`)
  - `npm run build` — PASS
  - `npm run test:e2e:api` — PASS (9/9 Playwright tests including Phase 9 Test 9: UI repo linking, one-time secret capture, signed webhook delivery, live Socket.IO move to `Review`, TaskDetails PR + commit SHA + omitted-file diff summary, and merged PR keeping `Done` human-controlled)
  - `npm run test:e2e -- --project=chromium` — PASS (42/42 local-mode tests, 9 API tests skipped)
- **Live integrations verified, simulated or unavailable**:
  - Verified live: PostgreSQL tables & migrations, NestJS raw-body HMAC webhook endpoint, Socket.IO real-time board updates, durable PostgreSQL async diff queue (`DiffQueueService`), and Chromium API + local E2E suites.
  - Simulated in tests: GitHub App webhook deliveries signed with real HMAC-SHA256 (`X-Hub-Signature-256`) and real raw JSON payloads sent over HTTP; Redis queue profile added in `docker-compose.yml` while default local/CI execution uses the durable PostgreSQL `GitHubDiffJob` worker so zero extra containers are required.
  - Not run in this session: Firefox and WebKit Playwright projects.
- **One design decision and its trade-off**:
  - **Durable PostgreSQL `GitHubDiffJob` queue processed asynchronously off the webhook HTTP path (with optional `profiles: ["queue"]` Redis in Docker Compose) rather than requiring Redis/BullMQ for every local run**: keeps webhook acknowledgment fast, guarantees job durability and idempotency in the same PostgreSQL database, and works out-of-the-box without mandatory Redis setup. Trade-off: multi-node horizontal worker fan-out would later plug BullMQ/Redis in front of `DiffQueueService.processJob(jobId)` using the existing `REDIS_URL` config.
- **Manual demo steps**:
  1. Start `npm run api:dev` and `npm run dev:api`, open `http://127.0.0.1:3000`, sign in, and open a board with `Todo`, `In Progress`, `Review`, and `Done` columns.
  2. Click **Board actions (`•••`) → GitHub integration**, link a repository (owner, repo, repository ID, installation ID), and copy the one-time webhook secret and `/webhooks/github` URL.
  3. Send a signed `pull_request` (`action: "opened"`) webhook mentioning a card's task key (e.g. `PL-1`) with changed files (including `package-lock.json`); watch the card move live into **Review**, open the card to inspect **GitHub activity** (linked PR, commit SHA, criteria checklist, and omitted-file disclosure), and send a signed merged PR webhook to confirm the card stays in **Review** with an audit comment until a human moves it to **Done**.
- **Remaining issues and next phase**:
  - Firefox and WebKit Playwright suites not run locally.
  - Next phase (final): **Phase 10 — Evaluation suite, operational guardrails, and portfolio release** (automated AI/RAG/MCP evaluation harness with fixtures & pass thresholds, per-workspace rate limits/quotas/cost budgets, prompt-injection & secret-redaction checks, production deployment documentation, and final portfolio release verification).

### Phase 10 — Evaluation suite, operational guardrails, and portfolio release
- **Outcome and user-visible changes**:
  - Added a **30-case labelled evaluation suite** (`evals/cases.json`) covering all 6 required domains (5 cases each): `planning` (`PLAN-01..05`), `retrieval` (`RET-01..05`), `grounding` (`GND-01..05`), `abstention` (`ABS-01..05`), `agent_behavior` (`AGT-01..05`), and `adversarial` (`ADV-01..05`), executed by `api/test/evaluation-and-guardrails.integration.spec.ts` and the CLI runner `scripts/run-evals.mjs`:
    - `npm run eval:ci`: deterministic zero-spend PR CI mode verifying all 30 cases against PostgreSQL (`pgvector/pg16`) and logging `[EvalReport]` with `suiteVersion`, `model`, `embeddingModel`, `promptVersions`, `retrievalVersion`, `passRate`, and `estimatedCostUsd`.
    - `npm run eval:live`: explicit live-model mode requiring `OPENAI_API_KEY` and a positive `EVAL_MAX_SPEND_USD` cap (aborts immediately if unset).
  - Added operational guardrails & resilience across the NestJS API (`api/src/common/`, `api/src/ai/`, `api/src/health/`, `api/src/demo/`):
    - **Sliding-window API rate limiter** (`api/src/common/rate-limit.middleware.ts`) with route-bucketed limits (`auth`, `ai`, `webhook`, `general`), standard `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, and `Retry-After` headers, returning structured `429 Too Many Requests` JSON responses.
    - **Route-aware JSON payload caps** (`api/src/common/raw-body.middleware.ts`): tight `1mb` default (`API_MAX_JSON_BODY`), `10mb` on `/boards/import`, `2mb` on `/webhooks/github`, `/documents`, and `/ai/brief/*`, while preserving `req.rawBody` for GitHub HMAC verification and returning clean `413 Payload Too Large` JSON responses.
    - **AI workspace quotas, daily USD spend budget & secret redaction** (`api/src/ai/ai.service.ts`, `shared/security-redaction.ts`): enforces per-user hourly run caps, per-workspace hourly run caps (`AI_MAX_RUNS_PER_WORKSPACE_PER_HOUR`), and 24-hour workspace USD spend budgets (`AI_MAX_DAILY_COST_USD`), redacts credentials (`sk-`, `ghp_`, `ghwh_`, `agtk_`, Bearer tokens, PostgreSQL passwords) before external model calls, and records `promptInjectionFlags` in `AiRun.metrics`.
    - **Enriched health check** (`api/src/health/health.controller.ts`): `GET /health` reports `status`, `database`, `uptimeSeconds`, `version`, `aiProvider`, `demoResetEnabled`, and `timestamp` (`503` if DB disconnected).
    - **Isolated resettable demo sandbox** (`api/src/demo/demo.controller.ts`, `src/board/WorkspacePanel.tsx`): `POST /demo/reset` strictly scoped to `LOCAL_DEMO_WORKSPACE_SLUG` and requiring `OWNER` membership on that workspace (never touches any other user's workspace), exposed in the UI under **Workspace & access → Workspaces → Reset demo workspace** only for the demo workspace owner.
  - Added production operations & deployment runbook (`docs/operations-and-deployment.md`), added a full PostgreSQL `pgvector/pg16` + API + MCP + `eval:ci` job to `.github/workflows/checks.yml`, and updated `README.md` into a portfolio-ready overview covering both offline local mode and the full-stack AI Kanban platform.
- **Files or modules to review**:
  - Evaluation suite & CLI runner: `evals/cases.json`, `scripts/run-evals.mjs`, `api/test/evaluation-and-guardrails.integration.spec.ts`, `tests/unit/securityAndRateLimit.test.ts`
  - Guardrails, redaction, health & demo reset: `shared/security-redaction.ts`, `api/src/common/rate-limit.middleware.ts`, `api/src/common/raw-body.middleware.ts`, `api/src/main.ts`, `api/src/ai/ai.service.ts`, `api/src/health/health.controller.ts`, `api/src/demo/demo.controller.ts`, `api/src/demo/demo.module.ts`, `api/src/app.module.ts`, `api/test/boards-and-tasks.integration.spec.ts`
  - Frontend demo reset action: `src/board/apiClient.ts`, `src/board/WorkspacePanel.tsx`
  - Docs, env & CI: `docs/operations-and-deployment.md`, `README.md`, `.env.example`, `.github/workflows/checks.yml`, `package.json`
- **Setup, migration and run commands**:
  - `npm run eval:ci` (runs all 30 labelled cases + operational guardrail checks against PostgreSQL with zero paid API spend)
  - `OPENAI_API_KEY=sk-... EVAL_MAX_SPEND_USD=1.00 npm run eval:live` (explicit spend-capped live model evaluation)
  - Full stack: `npm run db:up`, `npm run api:migrate`, `npm run api:seed`, `npm run api:build`, then `npm run api:dev` & `npm run dev:api`
- **Automated checks and results**:
  - `npm run api:typecheck` & `npm run api:build` — PASS
  - `npm run api:test` — PASS (9 files, 28 PostgreSQL integration tests including all 30 labelled evaluation cases & operational guardrail checks)
  - `npm run mcp:typecheck`, `npm run mcp:build`, `npm run mcp:test` — PASS (1 file, 2 live stdio integration tests)
  - `npm run eval:ci` — PASS (30/30 labelled cases passed, 100% pass rate, `[EvalReport]` emitted with recorded model/prompt/retrieval/embedding versions)
  - `npm run lint` & `npm run typecheck` — PASS (0 warnings)
  - `npm test` — PASS (10 files, 42 unit tests including `tests/unit/securityAndRateLimit.test.ts`)
  - `npm run build` — PASS
  - `npm run test:e2e:api` — PASS (9/9 Playwright API-backed E2E tests)
  - `npm run test:e2e -- --project=chromium` — PASS (42/42 local-mode tests, 9 API tests skipped)
- **Live integrations verified, simulated or unavailable**:
  - Verified live: PostgreSQL 16 (`pgvector`), NestJS API with rate limiting + payload caps + workspace spend budgets + RBAC + Socket.IO + stdio MCP + GitHub HMAC webhooks + isolated `POST /demo/reset`, 30-case evaluation suite (`eval:ci`), and both Chromium E2E suites.
  - Explicit opt-in not executed without API key: `npm run eval:live` (verified spend-cap / API-key gate; ready for live OpenAI runs when `OPENAI_API_KEY` is provided).
  - Not run locally: Firefox and WebKit Playwright suites (covered in `.github/workflows/checks.yml`).
- **One design decision and its trade-off**:
  - **Executing all 30 labelled cases from `evals/cases.json` directly against the live NestJS + PostgreSQL stack in deterministic PR CI (`eval:ci`) while gating paid LLM runs behind explicit `eval:live` + `EVAL_MAX_SPEND_USD`**: guarantees every PR exercises real database queries, real RBAC/HMAC/rate-limit middleware, and real RAG/planner code paths with zero flaky network calls or runaway CI bills. Trade-off: live LLM prose quality regressions are caught during explicit `eval:live` runs rather than on every automated PR commit.
- **Manual demo steps**:
  1. Run `npm run eval:ci` to inspect the 30-case evaluation suite and `[EvalReport]` metadata output.
  2. Start `npm run api:dev` and `npm run dev:api`, open `http://127.0.0.1:3000`, sign in as `alice@folio.local` (`demo-password-123`), modify a demo board, and click **Workspace & access → Workspaces → Reset demo workspace** to confirm the isolated demo sandbox restores cleanly without affecting `bob@folio.local`'s private workspace.
  3. Inspect `GET http://127.0.0.1:4000/health` and verify `X-RateLimit-*` headers on API responses.
- **Status**:
  - **All 10 phases across Stages 0–4 (Releases 1, 2, and 3) are complete and verified.**
