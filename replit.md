# Airdroplaunchpad.io

A planned crypto campaign platform for participants, project owners and administrators. Current delivery is Phase 0 documentation only, not a working product.

## Requirements and scope gates

- Start at [the Phase 0 overview](docs/phase-0/PROJECT_OVERVIEW.md); the uploaded blueprint is the initial business baseline.
- The user chose “Start fresh with Phase 0.” Do not assume prior product code is correct or reuse it blindly.
- On 2026-11-27 the user selected “Accept baseline only.” Phase 0 documentation is accepted; all pending decisions remain open, and Phase 1 is not authorized.
- No product implementation begins before the requirements baseline is documented and accepted. Later phases require separate authorization and dependency-aware acceptance.
- Keep [pending decisions](docs/phase-0/PENDING_DECISIONS.md) current. Do not invent tokenomics, rates, funding rules, addresses or reward formulas.
- Independent VPS/self-hosted deployment is a stated requirement but is not offered here; a Replit-hosted alternative has not been approved. Do not silently remove this mismatch.
- No paid services, production publication, real contracts or movement of funds without explicit authorization.
- Required Tasks must be backend-verified for referral qualification; Optional Tasks do not block it. Referral rewards draw only from the platform ALT pool, never project reward funds.
- No fabricated statistics, balances, email/social verification or blockchain success; claims require genuine final indexed evidence. Never request user private keys or seed phrases.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

_Populate as you build — short repo map plus pointers to the source-of-truth file for DB schema, API contracts, theme files, etc._

## Architecture decisions

- Architecture in the Phase 0 documents is proposed, not approved. In particular, React/Vite versus the blueprint's suggested Next.js and the identity provider remain open.
- The starter services/libraries below are scaffolding, not accepted product capabilities.

## Product

_Describe the high-level user-facing capabilities of this app once they exist._

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

_Populate as you build — sharp edges, "always run X before Y" rules._

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
