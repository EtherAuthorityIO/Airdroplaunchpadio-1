# Airdrop Launchpad

The international crypto campaign platform at airdroplaunchpad.com for participants, project owners and administrators. Phase 0 is accepted; Phase 1 technical foundation is implemented, locally verified and accepted by the user on 2026-11-27. Product panels and financial functionality are not part of Phase 1.

## Requirements and scope gates

- Start at [the revised Airdrop Launchpad baseline](docs/drop-connect/README.md), prepared for user acceptance. The [Phase 0 overview](docs/phase-0/PROJECT_OVERVIEW.md) preserves the original accepted baseline and history; conflicting names, panel counts and funding rules are historical.
- The user chose “Start fresh with Phase 0.” Do not assume prior product code is correct or reuse it blindly.
- On 2026-11-27 the user selected “Accept baseline only.” Phase 0 documentation is accepted.
- The user subsequently selected “Approve and start Phase 1,” approving Replit-hosted delivery instead of independent VPS/Docker hosting and React/Vite + Node/Express + PostgreSQL instead of the suggested Next.js frontend. Only Phase 1 implementation is authorized.
- The user selected “Accept Phase 1 only.” Phase 1 is accepted; this does not authorize Phase 2 or any later development.
- Subsequently the user selected “Prioritize working login,” authorizing the working shared-login request and its necessary managed identity setup. This supersedes the earlier decision-only restriction for that request, not for campaign, financial, mobile or other product implementation. It does not approve paid services or insecure fallback authentication.
- On 2026-12-14 the user explicitly authorized implementation in this workspace of the existing Airdrop Launchpad project tasks and their integration/testing work. This supersedes earlier implementation phase gates for that named scope only; it does not authorize publication, production schema/data changes, contract deployment, paid services or movement of funds.
- On 2026-11-27 the user selected “Accept and continue decisions,” authorizing identity/recovery decision work. The later 2026-12-14 task-scope authorization supersedes the earlier phase gate only for the existing Airdrop Launchpad tasks named in that request.
- Do not treat the shared-login request alone as authorization for campaign, financial, mobile or other product implementation. Apply the later named task-scope authorization only to those existing tasks; paid services, production changes, contracts, fund movement and publication still require separate approval.
- Keep [pending decisions](docs/phase-0/PENDING_DECISIONS.md) current. Do not invent tokenomics, rates, funding rules, addresses or reward formulas.
- Replit-hosted delivery is explicitly approved; the independent VPS/Docker hosting requirement was replaced with that alternative.
- No paid services, production publication, real contracts or movement of funds without explicit authorization.
- Task completion and referral qualification must be backend-verified. The Airdrop Launchpad revision supersedes platform-only ALT referral funding: campaign owners configure campaign-funded referral allocations, split equally across five levels.
- No fabricated statistics, balances, email/social verification or blockchain success; claims require genuine final indexed evidence. Never request user private keys or seed phrases.

## Airdrop Launchpad requirements revision

- The user explicitly selected “Update the existing project” for the Airdrop Launchpad requirements. This revises the existing airdroplaunchpad.com product; do not create a separate product or discard the accepted Phase 1 foundation.
- For future project visuals, use the user-provided `attached_assets/AirdropLaunchpad-Brand-Kit_1796364820848.zip`. Follow its logo/background variants, palette, font guidance, and clear-space/minimum-size rules.
- Revision source: `attached_assets/Pasted--DROP-CONNECT-PROJECT-DEVELOPMENT-REQUIREMENTS-Project-_1795762698814.txt`.
- Reconcile the revision before later implementation: it specifies exactly three panels, website/Android/iOS delivery, campaign-funded five-level referrals and 15 blockchain networks including TRON. Earlier conflicting panel/funding/token requirements are historical, not instructions to silently override this revision.
- The user selected “Inside Admin panel (recommended)”: exactly three panels are User, Project Desk and Admin. Super Admin remains a protected role with its approved rights inside Admin, not a fourth panel.
- The user selected “Partial claims, two attempts each”: permit later claims for newly eligible unpaid rewards, with up to two attempts per claim batch. Never pay the same reward twice. This supersedes the document's conflicting one-successful-claim-per-wallet/campaign rule.
- The token-symbol answer was the comment “ALC.” Use ALC as the single token symbol rather than retaining DCT or legacy ALT labels. No supply, chain, decimals or contract address is implied.
- These are requirements decisions only. Preserve accepted Phase 1 evidence and identity/security decisions; do not treat them as authorization to start all development phases.
- The revised nine-document package maps all 27 source sections to rules, backend/data/API ownership, website/Android/iOS applicability and planned acceptance checks. The revised roadmap is proposed for review, not approved execution order or authorization.
- `python3 scripts/src/build-drop-connect-review.py` checks documentation consistency/coverage and builds the self-contained review under ignored generated output. It does not test or alter product functionality.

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

- Provide one Admin panel with a protected Super Admin role. The Super Admin has all application permissions and can create/manage multiple subordinate admin accounts and grant/revoke administrator and user permissions. These permissions do not bypass audit, financial rules, wallet authorization or backend security.
- Do not show Admin or Super Admin links on the public front page. Include a project-listing link in the public footer. Hiding links is not access control; protect every administrative page and API on the backend.
- “Project Listing” means the Project Owner management panel, named Project Desk in Airdrop Launchpad. The three panels are User, Project Desk and Admin, with Super Admin as a role inside Admin. Preserve the public footer project-listing entry and provide the requested common login with three panel choices.
- All applicable panels require attractive, user-friendly sign-in, forgot-password and related account flows. Do not interpret “latest features” as permission to add unspecified features.
- Provide a centralized, permission-controlled email administration section for dynamic email configuration and all required email categories. Real provider delivery, authentication-email compatibility and sender verification must be checked, not assumed.
- The user confirmed 15-day retention for routine admin activity only. Sensitive security/financial audit evidence is excluded from that cleanup and follows its separately approved retention policy; do not delete it under the routine-activity rule.
- The user supplied the intended primary project/bootstrap Super Admin email in chat. Do not copy account identifiers or the supplied passcode into documentation/source. Provision through verified identity and secure configuration, not automatic privilege assignment to an arbitrary matching email.
- The user later reversed the email-only decision and explicitly chose Google sign-in alongside Airdrop Launchpad email/password authentication. Keep the 6-character password minimum; do not use Clerk Managed Sign-in or Replit Auth. Preserve existing account IDs and linked application data.
- Application authorization uses app-owned PostgreSQL sessions. Clerk is used only for Google OAuth identity verification and verified legacy-account recovery; never treat a Clerk session as an application session. Match verified Google emails to one canonical app user and store a separate identity mapping rather than replacing user IDs.
- Google OAuth must always pass through a callback that finalizes the Clerk session before exchanging the identity with the app. Verify the redirect, callback, same-origin cookie exchange, and recovery path as one flow. Do not add browser bearer-token auth or tell the user to retry as a permanent fix.
- Signup, password-reset, and wallet-change OTPs are sent only through configured Hostinger SMTP. There is no development OTP preview or log fallback. Keep these OTP flows unchanged. Enable only Google in the Clerk SSO provider configuration when needed; do not modify shared Clerk secrets or unrelated providers.
- A server-side panel-access check uses local app roles; selecting a panel never grants privileges. No Super Admin or other privileged account is seeded.
- A specific verified Admin account may also receive separate Project Desk access without replacing its Admin role. This grant is per-account, must be enforced server-side, and must not expand Project Desk access to all admins.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck the workspace and build the product frontend/API
- `APP_ENV=development pnpm run verify:foundation` — clean dependency installation, migration/idempotence, contract generation, tests, production builds and credential hygiene; development only
- `pnpm run test` — API/database and frontend component tests
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run generate` — generate versioned migrations from schema changes
- `APP_ENV=development pnpm --filter @workspace/db run migrate:dev` — apply versioned migrations and verify the development installation identity
- Required env: `DATABASE_URL` — Postgres connection string

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- [Airdrop Launchpad requirements review](docs/drop-connect/README.md) — current proposed baseline, reconciliation, input gates and cross-platform roadmap
- [Phase 1 foundation and operations](docs/phase-1/FOUNDATION.md) — installation, environment controls, CI and manual-delivery configuration
- [Phase 1 completion report](docs/phase-1/PHASE_1_REPORT.md) — evidence, scope and acceptance
- `lib/api-spec/openapi.yaml` — API contract; regenerate clients/validators after edits
- `lib/db/src/schema`, `lib/db/migrations` — schema and versioned development migrations
- `artifacts/airdroplaunchpad/src/index.css` — frontend theme

## Architecture decisions

- Replit hosting and React/Vite + Node/Express + PostgreSQL are approved. Airdrop Launchpad uses app-owned email/password sessions and Google OAuth as a verified identity bridge only; Clerk is not the app's managed password or session system.
- No runtime or deployment-build DDL. Replit Publish owns managed production schema updates; the versioned migration command is development-only and fails in production mode.
- Database installation identity is checked against APP_ENV. A copied/misbound database fails readiness rather than being silently relabeled by startup.
- No cache or worker is required by the read-only Phase 1 surface. Never put correctness-critical state solely in memory.
- The starter services/libraries below are scaffolding, not accepted product capabilities.

## Product

- Current visible surface includes the live foundation status page and one shared login chooser for User Panel, Project Desk and Admin. Sign-in and sign-up offer Google OAuth plus app-owned email/password; email registration and password reset use Hostinger email OTP, and passwords have a 6-character minimum. API authorization checks local roles and denies ungranted panel access. This does not implement the full role-management/admin panels, password/MFA policy configuration, email administration, or campaign/wallet/reward features.

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

- API code generation cleans and recreates generated directories. Do not overlap it with browser verification; a running Vite server can briefly report missing generated modules. Finish codegen, then restart the frontend after the batch before checking the preview.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
