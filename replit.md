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

## Mandatory development and completion requirements

For every development step, the following requirements are mandatory:

1. **100% Development:** Complete every point and requirement provided in that step. Do not leave any part incomplete.
2. **Full Implementation:** Implement all required frontend, backend, database, business logic, permissions, access controls, and configurations related to the specified requirements.
3. **Complete Functionality:** Every button, option, setting, permission, and action must work as expected. Do not create UI-only or demo implementations.
4. **Complete Testing:** Thoroughly test all implemented functionality before declaring the step complete.
5. **Zero Pending Work:** Do not leave placeholders, unfinished features, missing permissions, incomplete integrations, or pending tasks for later.
6. **No Deferred Work:** Do not respond with statements such as "this needs to be completed later," "remaining work," or "we will implement this in the next phase" for requirements included in the current step.
7. **Completion Verification:** Declare a step complete only after all its specified requirements have been fully implemented and tested successfully.

**Strict Rule: 100% Development + 100% Implementation + 100% Testing + Zero Pending Work.**

Do not move to the next step until the current step is fully completed and verified. Do not add features or requirements that the user has not explicitly provided.

## Additional administration requirements

- Provide distinct Super Admin and Admin panels. The Super Admin has all application permissions and can create/manage multiple subordinate admin accounts and grant/revoke administrator and user permissions. These permissions do not bypass audit, financial rules, wallet authorization or backend security.
- Do not show Admin or Super Admin links on the public front page. Include a project-listing link in the public footer. Hiding links is not access control; protect every administrative page and API on the backend.
- The requested panel labels are Super Admin, Admin, Project Listing and User. Clarify whether “Project Listing” means the existing Project Owner Panel or the public listing before changing the accepted owner-panel scope.
- All applicable panels require attractive, user-friendly sign-in, forgot-password and related account flows. Do not interpret “latest features” as permission to add unspecified features.
- Provide a centralized, permission-controlled email administration section for dynamic email configuration and all required email categories. Real provider delivery, authentication-email compatibility and sender verification must be checked, not assumed.
- The user requested 15 days of admin activity logs. Clarify whether this means routine activity retention or also sensitive financial/security audit evidence before implementing any automatic deletion; the accepted immutable financial/audit requirements remain in force.
- The user supplied the intended primary project/bootstrap Super Admin email in chat. Do not copy account identifiers or the supplied passcode into documentation/source. Provision through verified identity and secure configuration, not automatic privilege assignment to an arbitrary matching email.
- These additions do not silently resolve hosting, stack, identity, email-provider or other open baseline decisions.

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
