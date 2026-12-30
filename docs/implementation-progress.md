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
