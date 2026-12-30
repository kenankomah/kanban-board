# AI Kanban — Implementation Progress Log

## Current Status
- **Completed**: Stage 0 (Baseline Review) and Stage 1 (Phase 1 — Persist the existing board)
- **Next phase**: Phase 2 — Identity, workspaces and access (Stage 2)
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
