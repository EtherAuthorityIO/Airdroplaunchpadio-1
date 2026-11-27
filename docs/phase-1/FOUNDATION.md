# Phase 1 — Technical Foundation and Operations

## Approved scope

The user explicitly approved Replit-hosted delivery and React/Vite + Node/Express + PostgreSQL, and authorized Phase 1. This replaces the source's independent VPS/Docker deployment proposal. Publication, subscriptions, real contracts/funds and subsequent phases are not authorized.

This phase implements repository/frontend/backend architecture, database setup and versioned development migrations, environment isolation controls, structured logging, safe errors, health checks, API documentation, CI checks and manual-delivery configuration. It does not implement the public campaign website or role panels and does not present a demo of them.

## Repository boundaries

| Location | Responsibility |
|---|---|
| `artifacts/airdroplaunchpad` | React/Vite frontend at `/`, generated query hooks, truthful live-readiness states and accessible not-found page |
| `artifacts/api-server` | Node/Express API at `/api`, process lifecycle, config validation, safe middleware and read-only readiness |
| `lib/db` | PostgreSQL/Drizzle models, generated SQL/snapshots and development-only migration command |
| `lib/api-spec` | OpenAPI source of truth |
| `lib/api-client-react`, `lib/api-zod` | Generated React Query client and server response validators |
| `scripts` | Post-merge setup, credential-hygiene check and repeatable foundation verification |
| `.github/workflows/foundation.yml` | Pull-request/main/manual CI using a disposable PostgreSQL fixture; no deployment job |

No artifact imports another artifact's application code. Shared types and data access live in libraries. The existing component sandbox is not a product service or part of production builds.

## Local installation and verification

Use Node.js 24 and pnpm 10.26.1. Replit supplies the development PostgreSQL connection through managed `DATABASE_URL`; do not copy it to source or documentation.

```sh
pnpm install --frozen-lockfile
APP_ENV=development pnpm --filter @workspace/db run migrate:dev
APP_ENV=development pnpm run verify:foundation
```

Start the registered frontend and API workflows, not parallel hand-started servers. The workflows inject their assigned ports/base paths. Both servers bind to `0.0.0.0`. The API development workflow sets `APP_ENV=development`; its command sets `NODE_ENV=development`.

The root build checks all workspace package types, then builds only the product frontend and API. Frontend static assets are generated under its `dist/public`; the API bundle embeds the current OpenAPI document, so documentation does not depend on source files being available at runtime.

## Database, migrations and installation identity

The only product database object introduced in Phase 1 is `foundation_installation`, an operational singleton containing schema version, environment and installation time. It contains no users, campaigns, rewards, wallets, treasury data or invented statistics.

The generated initial migration and Drizzle snapshot/journal are committed. To evolve the development schema:

```sh
pnpm --filter @workspace/db run generate
# Review the SQL and snapshot before applying.
APP_ENV=development pnpm --filter @workspace/db run migrate:dev
```

The migration command refuses non-development `APP_ENV` and production `NODE_ENV`. Before any DDL, it checks an existing installation binding and rejects foreign environments or incompatible versions. It applies migration history transactionally through Drizzle and creates the development identity only if none exists. It does not silently overwrite another environment binding or incompatible version. Re-running it is idempotent.

**Managed production schema:** Replit Publish owns the development-to-production schema diff. No application startup DDL, production migration script or deploy-build schema mutation exists. See [Replit's documented publishing migration flow](https://docs.replit.com/features/data-and-storage/publish-database-changes).

**Data binding:** startup never silently relabels a copied database. If staging or production contains a development installation marker, readiness fails closed. During the separately authorized setup of a distinct staging/production application/database, an authorized operator must initialize/verify its operational identity as data in that environment, then require its readiness check to pass. That is environment commissioning, not a production schema script or a shared database design.

## Environment-isolation contract

| Setting | Development | Staging | Production |
|---|---|---|---|
| `APP_ENV` | `development` | `staging` | `production` |
| `NODE_ENV` | `development` or local `test` | `production` | `production` |
| Database | Managed development database | Distinct staging application's database | Managed production database |
| Installation marker | Must match `development` | Must match `staging` | Must match `production` |
| Credentials/provider apps | Development only | Separate staging values | Separate production values |
| Schema application | Reviewed development migration command | Staging app's managed schema workflow | Publish-owned schema diff |

Runtime configuration requires explicit environment, a valid port, a PostgreSQL connection and exact optional CORS origins. Production-mode code cannot run under development configuration. Staging and production require production-mode runtime. A database/installation mismatch fails readiness; there is no environment fallback or automatic secret copying.

The configuration and mismatch controls are implemented and unit/API-tested. Phase 1 creates no staging or production deployment. Their live commissioning belongs to the authorized launch process; this report does not assert that remote environments already exist.

## Configuration inventory

| Variable | Handling |
|---|---|
| `DATABASE_URL` | Runtime-managed secret; required, never printed or placed in frontend code |
| `APP_ENV` | Explicit per-environment value; development/production workflow definitions set their own values |
| `NODE_ENV` | Development script vs production run config; validated against APP_ENV |
| `PORT` | Assigned by artifact workflow; production API configured to its service port |
| `BASE_PATH` | Assigned by frontend artifact; registered at `/`; static build supports that registered root |
| `ALLOWED_ORIGINS` | Optional comma-separated exact origins, no wildcard; HTTPS outside development. Unlisted cross-origin callers denied |
| `LOG_LEVEL` | Pino log level; default info; no sensitive payload logging |
| `SESSION_SECRET` | Existing secret left untouched; not used until an authorized identity/session design requires it |

No credentials were requested, viewed, hardcoded, logged or added to the generated public page.

## Health, docs and response behavior

| Endpoint | Behavior |
|---|---|
| `GET /api/healthz` | Compatible legacy process health: `{status:"ok"}` |
| `GET /api/health/live` | Process accepting requests; independent of DB availability |
| `GET /api/health/ready` | 200 only if database query, required schema and environment binding all pass; otherwise 503 |
| `GET /api/foundation` | 200 with explicit ready/not_ready result for a readable degraded UI; four actual checks and server timestamp |
| `GET /api/docs` | Human-readable documentation derived from the same OpenAPI contract |
| `GET /api/openapi.json` | Complete current machine-readable contract |
| `GET /api/docs.css` | Local documentation stylesheet; no third-party script |

Readiness uses bounded connection/query timeouts and does not return database identifiers, errors or credentials. API results are schema-validated. HTTP errors return a safe code/message/server-generated request ID. Unknown routes are JSON 404; malformed JSON is 400; oversized JSON is 413; denied origins are 403; unexpected errors are generic 500 without a stack.

The frontend reads only the generated foundation hook; it polls every 30 seconds and on focus, supports manual refresh, disables repeat refresh while fetching, and explicitly labels stale results. Loading placeholders are temporary loading indicators, not unfinished product features or fabricated records.

## Logging, errors and process lifecycle

- Pino outputs structured JSON in development and production; each request gets a fresh correlation UUID.
- Request logs contain method/path without query parameters. Bodies, authorization, cookies and raw dependency errors are not logged.
- Sensitive top-level key redaction is configured as defense in depth.
- Helmet adds security headers; permissive wildcard CORS is removed; request body limits and bounded database/request timeouts apply.
- SIGTERM/SIGINT initiate graceful drain, close idle/listening connections and database pool, with bounded shutdown time.
- Runtime readiness is a live observation, not an uptime guarantee or an accepted production SLO.

Routine admin activity retention of 15 days is a confirmed rule for the admin feature, not a reason to delete financial/security audit evidence. Phase 1 process request logs are not represented as the unimplemented administrative audit system.

## Cache and queue applicability

The Phase 1 application is read-only infrastructure inspection with no email/social/claim task, async mutation or correctness-critical cache. It requires neither Redis nor a worker service. Introducing either now would add an unnecessary service.

The accepted architecture specifies transactionally written PostgreSQL outbox records, leased/retryable jobs and domain-scoped idempotency when later authorized modules introduce external effects. Cache must never become the source of financial truth. This is an applicability decision, not a stub worker or a fake queue.

## CI and controlled delivery

The committed workflow installs pinned Node/pnpm dependencies, verifies a clean frozen-lockfile installation, runs migrations twice, regenerates contract types, runs tests/typechecks/builds and checks credential hygiene. It rejects uncommitted generated API changes and retains verification logs.

CI uses an ephemeral PostgreSQL service bound only to runner loopback with no live credentials. That fixture is not the production infrastructure and does not introduce Docker hosting into Replit. The same validation command runs locally; no remote hosted CI execution is claimed without an observed run.

API production config runs the built Node bundle with `NODE_ENV=production` and `APP_ENV=production`. Frontend production config serves static built assets with SPA rewrites. No development server, database migration or auto-publish command runs during delivery. Publication remains a manual, separately authorized action.

## Recovery and security boundaries

Development recovery uses Replit checkpoints. Production recovery uses the platform's documented database recovery controls; this application does not create dump jobs, backup tables or a second backup database. A pre-change checkpoint, reviewed additive migration and compatible application rollback are the foundation procedure. Actual restore drills, operational RPO/RTO, on-call alerts and production acceptance are separately specified in the baseline's QA/launch phases and are not falsely claimed here.

This foundation exposes no account creation, role assignment, administrative/financial mutation or wallet signing operation. It is not a security certification or a guarantee that the full product exists.
