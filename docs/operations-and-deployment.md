# Operations, Security & Deployment Runbook

This runbook covers deploying, operating, backing up, and securing the full-stack **AgentLane AI Kanban** platform (`Next.js 16` frontend + `NestJS 11` API + `PostgreSQL 16 / pgvector` + optional `Redis` queue + standalone `stdio` MCP server).

---

## 1. Architecture & Runtime Modes

| Mode | Frontend | Backend | Persistence | Use Case |
| --- | --- | --- | --- | --- |
| **Local / Offline** | `npm run dev` or `npm start` | None (`NEXT_PUBLIC_API_URL` unset) | Browser `localStorage` (`kanban.workspace.v1`), Web Locks, JSON backup/export | Offline use, local-only Playwright/visual regression baseline |
| **Full-Stack API** | `NEXT_PUBLIC_API_URL=https://api.example.com` | `api/` (`node api/dist/api/src/main.js`) | PostgreSQL 16 + `pgvector` + Prisma migrations | Multi-user workspaces, Socket.IO real-time, RAG, MCP agents, Sprint Planner, GitHub App webhooks |

---

## 2. Production Environment Checklist

Copy `.env.example` to `api/.env` (and configure platform secrets in your deployment host) before launch:

- **Database**: `DATABASE_URL` pointing to PostgreSQL 16 with the `vector` extension (`pgvector/pgvector:pg16`).
- **Networking & Cookies**:
  - `API_HOST=0.0.0.0` (inside containers behind a reverse proxy/TLS terminator; keep `127.0.0.1` for local dev).
  - `API_PORT=4000`
  - `CORS_ORIGIN=https://app.example.com` (comma-separated exact origins; never `*` with `credentials: true`).
  - `SESSION_COOKIE_SECURE=true` (mandatory over HTTPS in production).
- **Google OAuth 2.0 (Optional)**:
  - `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from a **Web application** OAuth 2.0 client in Google Cloud Console.
  - `GOOGLE_CALLBACK_URL=https://api.example.com/auth/google/callback` (must exactly match an Authorized redirect URI in Google Cloud Console).
  - `APP_URL=https://app.example.com` (used as the default post-login redirect target and allowed origin). Keep the API and frontend on the same site/host scheme so `SameSite=Lax` session cookies are sent cleanly, and set `SESSION_COOKIE_SECURE=true` over HTTPS.
- **Demo Sandbox Isolation**:
  - Set `LOCAL_DEMO_ENABLED=false` in production unless hosting a public portfolio demo sandbox.
  - When hosting a public demo, set `LOCAL_DEMO_ENABLED=true`, `LOCAL_DEMO_WORKSPACE_SLUG=demo-local`, and rotate `DEMO_USER_PASSWORD`. `POST /demo/reset` is strictly scoped to that single workspace slug and requires `OWNER` membership on that workspace.
- **AI Provider & Quotas**:
  - `AI_PROVIDER=stub` (deterministic offline/CI mode) or `AI_PROVIDER=openai` with `OPENAI_API_KEY` and `OPENAI_MODEL`.
  - `AI_TIMEOUT_MS=25000`, `AI_MAX_RETRIES=2`, `AI_MAX_OUTPUT_TOKENS=2500`.
  - `AI_MAX_RUNS_PER_USER_PER_HOUR=60`
  - `AI_MAX_RUNS_PER_WORKSPACE_PER_HOUR=250`
  - `AI_MAX_DAILY_COST_USD=5.00` (enforces 24h per-workspace USD spend budget via `AiRun` records).
  - `EMBEDDING_PROVIDER=local` (deterministic 384-dim local hash) or `openai` (`OPENAI_EMBEDDING_MODEL=text-embedding-3-small`).
- **Rate Limits & Payload Caps**:
  - `API_MAX_JSON_BODY=1mb` (default JSON body limit; `/boards/import` allows `10mb`, `/webhooks/github`, `/documents`, and `/ai/brief/*` allow `2mb`).
  - `API_RATE_LIMIT_WINDOW_MS=60000`
  - `API_RATE_LIMIT_MAX_REQUESTS=600` (general routes)
  - `API_AUTH_RATE_LIMIT_MAX_REQUESTS=30` (`/auth/login`, `/auth/register`, `/auth/google/*`)
  - `API_AI_RATE_LIMIT_MAX_REQUESTS=40` (`/ai/*`, `/refine`, `/ask`, `/sprint-proposals`, `/summaries/generate`)
  - `API_WEBHOOK_RATE_LIMIT_MAX_REQUESTS=120` (`/webhooks/github`)
- **Scheduled Summaries & Optional Queue**:
  - `SUMMARY_SCHEDULER_ENABLED=false` by default; enable explicitly when running scheduled stand-up/weekly digests.
  - Optional Redis profile in Docker Compose: `docker compose --profile queue up -d` with `REDIS_URL=redis://127.0.0.1:6379`.

---

## 3. Health Checks & Monitoring

`GET /health` executes `SELECT 1` against PostgreSQL and returns `200 OK` when healthy (or `503 Service Unavailable` when the database is unreachable):

```json
{
  "status": "ok",
  "database": "connected",
  "uptimeSeconds": 142,
  "version": "0.1.0",
  "aiProvider": "stub",
  "demoResetEnabled": true,
  "timestamp": "2026-12-31T01:45:00.000Z"
}
```

- Wire container orchestrator liveness/readiness probes to `GET /health`.
- Monitor `429` (`X-RateLimit-*`, `Retry-After`), `413` (`Payload Too Large`), and `AiRun` failure rates / latency via `GET /workspaces/:workspaceId/ai/runs`.

---

## 4. Database Migrations, Backup & Restore

### Applying Migrations

```sh
npm run api:migrate
npm run api:build
```

### Logical Backup (`pg_dump`)

```sh
docker exec kanban-postgres pg_dump -U kanban -Fc kanban > backups/kanban-$(date +%Y%m%d-%H%M%S).dump
```

### Restore Verification (`pg_restore`)

```sh
docker exec -i kanban-postgres pg_restore -U kanban -d kanban --clean --if-exists < backups/kanban-YYYYMMDD-HHMMSS.dump
```

Recommended schedule: daily automated `pg_dump -Fc` snapshots shipped to encrypted object storage with monthly restore drills into a staging database.

---

## 5. Security & Trust Boundaries

1. **Workspace Isolation & RBAC**: Every board, task, document, sprint proposal, and GitHub route enforces centralized `AccessPolicyService` checks (`OWNER`, `EDITOR`, `VIEWER`). Non-members receive `404` to prevent workspace/ID enumeration; viewers receive `403` on mutations.
2. **Scoped Agent Tokens (`mcp/`)**: `AgentToken` values are stored as SHA-256 hashes, scoped to a subset of the issuing user's permissions, and revoked immediately on `DELETE /workspaces/:workspaceId/agent-tokens/:id`.
3. **Human-Controlled `DONE` Boundary**: Neither `AgentToken` mutations nor merged GitHub PR webhooks can move tasks into `DONE` columns. Agents and PRs can advance work to `REVIEW` and append audit comments; human members approve completion.
4. **Raw-Body GitHub HMAC & Replay Protection**: `POST /webhooks/github` verifies raw request bytes (`req.rawBody`) with `crypto.timingSafeEqual` against `X-Hub-Signature-256`, enforces one-repo-per-board + installation ID matching, and deduplicates `X-GitHub-Delivery` atomically in PostgreSQL.
5. **Secret Redaction & Prompt-Injection Telemetry**: `shared/security-redaction.ts` strips API keys (`sk-`), Google OAuth client secrets (`GOCSPX-`), GitHub tokens (`ghp_`, `ghwh_`), agent tokens (`agtk_`), Bearer headers, and PostgreSQL credentials before external model calls, and flags prompt-injection patterns in `AiRun.metrics`.
6. **Progressive WebMCP Boundary**: Browser-side `document.modelContext` tools strictly wrap existing React UI controls inside `useEffect` (`AbortSignal` cleanup) and never bypass backend authorization.
7. **Google OAuth 2.0 + PKCE & Open-Redirect Protection**: `api/src/auth/google-oauth.service.ts` uses PKCE (`S256`), a 10-minute HMAC-signed HttpOnly `kanban_google_oauth` state cookie, OIDC `id_token` verification (`iss`, `aud`, `exp`, `nonce`, `sub`, `email_verified`), and allowed-origin validation on `redirectTo` targets (`CORS_ORIGIN` / `APP_URL`) before redirecting back with a `kanban_session` cookie.

---

## 6. Evaluation Suite (CI vs Live Model Runs)

- **PR / CI Deterministic Suite (zero paid API spend)**:
  ```sh
  npm run eval:ci
  ```
  Executes all 30 labelled cases in `evals/cases.json` across `planning`, `retrieval`, `grounding`, `abstention`, `agent_behavior`, and `adversarial`, plus operational guardrail assertions (`429` rate limit, `413` payload cap, `429` workspace USD spend cap, `GET /health`, and isolated `POST /demo/reset`).
- **Explicit Live-Model Run (spend-capped)**:
  ```sh
  OPENAI_API_KEY=sk-... EVAL_MAX_SPEND_USD=1.00 npm run eval:live
  ```
  Aborts immediately if `OPENAI_API_KEY` is missing or `EVAL_MAX_SPEND_USD` is invalid, and logs `[EvalReport]` with `model`, `promptVersions`, `retrievalVersion`, `embeddingModel`, `passRate`, and `estimatedCostUsd`.
