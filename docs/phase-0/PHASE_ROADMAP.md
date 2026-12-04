# Phase Roadmap and Acceptance Gates

> Historical phase inventory. The [revised Airdrop Launchpad roadmap](../drop-connect/ROADMAP.md) preserves these domain IDs and accepted Phase 0/1 evidence while proposing dependency-aware execution and real Android/iOS workstreams. Its proposed ordering still requires user acceptance.

**Authorization:** Phase 0 and Phase 1 are accepted. The user approved D-01/D-02 and selected “Accept Phase 1 only.” On 2026-11-27, “Accept and continue decisions” separately confirmed Phase 1 acceptance and authorized identity/recovery decision work only. Later phase implementation remains unauthorized.

## Status vocabulary

- **NOT STARTED:** no product implementation for the phase.
- **IN PROGRESS:** authorized work is being prepared.
- **BLOCKED:** a dependency/decision prevents progress; name it.
- **IMPLEMENTED:** deliverables exist but are not accepted.
- **TESTING:** relevant verification is in progress.
- **ACCEPTED:** all criteria and dependencies passed, evidence reviewed, acceptance recorded.

“COMPLETE” is not an alternate shortcut. A build passing or a rendered page does not establish acceptance.

## Phases

| Phase | Objective / scope | Dependencies and decision gates | Required acceptance evidence | Current status |
|---|---|---|---|---|
| 0 — Requirements and discovery | Document overview, requirements/rules, traceability, architecture, entity/ER design, API boundaries, roadmap and pending decisions | Uploaded source; user chose fresh start; prior conversations unavailable and disclosed | All nine documents, source coverage, explicit proposals/blockers, phase report and user baseline acceptance | ACCEPTED — baseline only, 2026-11-27 |
| 1 — Foundation and infrastructure | Repository/frontend/backend boundaries, DB/migrations, conditional cache/queue, environment isolation, logging/errors/health, API docs, CI and approved hosting foundation | Phase 0 accepted; D-01/D-02 approved; no unapproved paid service | Clean install, migration clean/upgrade checks, typecheck/build/health, secret checks, CI evidence and deployment documentation matching approved scope | ACCEPTED — “Accept Phase 1 only”; confirmed through “Accept and continue decisions,” 2026-11-27; prior local verification evidence retained |
| 2 — Authentication and identity | Participant/owner registration, OTP, login/logout/reset/sessions, roles, admin provisioning/MFA, status and middleware | Phase 1; D-03 identity, D-04 password, D-05 minimum real email, D-16 permission/provisioning | Unauthorized/wrong-role/suspended access denied; real OTP/reset delivery and expiry/attempt/replay/cooldown, session revoke and admin MFA tests | NOT STARTED |
| 3 — Public website / UX | All specified public/auth/legal routes, white/blue responsive identity and real published data | Phases 1–2; campaign contracts from 6; legal publishing from 12 for final legal acceptance; D-18 UX and D-21 public content/contact | Route/nav/forms/search/filter and responsive/accessibility evidence; no placeholder stats; loading/empty/error states; legal approval not implied | NOT STARTED |
| 4 — User panel | Profile/dashboard/discovery/joined campaigns/tasks/history/referrals/ALT/project rewards/wallets/claims/notifications/security | Phases 2–3 plus working 6–9/11 for affected actions; D-10 task, D-11 reward, D-19 reporting | Every visible action backed by API/persistence; user isolation; ledger-correct per-asset balances; secure wallet/claim state checks | NOT STARTED |
| 5 — Owner panel | Onboarding/approval/projects/assets/tokens/campaign create-edit-submit, monitoring/analytics/reward reports | Phase 2; domain engines 6/8, admin review 10; D-09 lifecycle, D-12 funding, D-20 owner model | Ownership denial across reads/writes/exports; approval rules and dates/budgets/allocation tests; complete lifecycle journey | NOT STARTED |
| 6 — Campaign/task engine | Both campaign types, lifecycle, configurable social/website/email/interactive tasks, adapters/manual review, history/retries/duplicates | Identity/projects contracts; D-06 social permissions, D-09 lifecycle, D-10 task semantics; real email where used | Required/Optional rules, valid states, authenticated verifier evidence, no client manipulation, retry/replay/concurrency and audit tests | NOT STARTED |
| 7 — Referral / eligibility | Codes/links/attribution/direct network, qualified required-task evaluation, anti-self/cycle/fraud, commission framework and ledger idempotency | Verified Phase 6 tasks; ALT ledger interface from 8; D-07 rates/levels/caps/payout, D-08 ALT funding, D-10 qualification | Attribution/required-only qualification tests; duplicate/cycle/concurrency controls; approved policy calculations and strictly ALT funding | NOT STARTED |
| 8 — ALT / reward engine | ALT configuration/pools, project allocation, eligibility/calculation/ledger, lifecycle, partial claim accounting, adjustments/reconciliation/history | D-08 tokenomics/funding, D-11 formula/rounding, D-12 project funding; identity/audit and campaign policies | Traceable independent pools; unauthorized issuance denied; formula vectors, precision/concurrency/reversal/reconciliation and partial reservation tests | NOT STARTED |
| 9 — Wallets / blockchain | EVM and Solana adapters, ownership/network selection, contracts, real transactions/monitoring/finality/indexing/failure reconciliation | Phase 8; D-12 distribution model, D-13 chain/wallet/RPC/finality/contracts; explicit approval for real funds/contracts | Approved per-chain compatibility matrix and testnet evidence; recipient/asset/amount/event/finality verification, failed/pending/duplicate/reorg/partial tests | NOT STARTED |
| 10 — Admin / operations | Full dashboards/user/owner/project/campaign/task/reward/ALT/treasury/chain administration, roles/MFA/audit/settings/support | Phase 2 access plus relevant domain engines; D-16 permission/approval matrix, D-17 support/fraud | Permission matrix including negative paths; sensitive-action audit; restricted financial/chain operations and accurate dashboard reconciliation | NOT STARTED |
| 11 — Email / notifications | Full configurable provider/SMTP/templates/OTP/reset/campaign/reward/claim/referral/in-app delivery, queues/retries/preferences/logs | Minimum auth email in 2; D-05 provider, D-17 communication policy | Actual configured delivery tests, retry/bounce/failure/duplicate/abuse controls, persistent recipient-scoped notifications | NOT STARTED |
| 12 — Legal / compliance | Terms/Privacy/Risk versions, admin editor/publication, acceptance/consent/audit | D-14 legal/jurisdiction/KYC/retention and qualified review; access/audit | Published current versions, durable version-specific acceptances, publication permission tests; separate legal sign-off before production | NOT STARTED |
| 13 — Analytics / reporting | All participant/owner/admin reports, filters/exports and financial/chain audit reports | Authoritative domain records; D-19 metric/export/privacy definitions | Reconcile aggregates to source/ledger/chain; date boundaries, export authorization and owner isolation; no hardcoded stats | NOT STARTED |
| 14 — Integrated QA / security / performance | Unit/API/DB/UI/browser/E2E/identity/roles/referral/tasks/rewards/blockchain/email/security/load/restore/responsive/a11y | All relevant modules implemented; D-15 recovery/operating targets, D-18 quality matrix | All source critical journeys; no unresolved critical/high defects; ledger and role-boundary checks; measured load/restore and test evidence | NOT STARTED |
| 15 — Production / launch | Approved hosting/domain/DNS/HTTPS/production DB/secrets/email/RPC/monitoring/backups/migrations/rollback/smoke/operations | Accepted dependent phases; D-01 hosting resolution; all production-critical decisions; explicit production/funds authorization | Live approved-domain/HTTPS/health/auth/campaign/admin/email/RPC checks, monitoring/restore/rollback evidence, signed launch checklist; no critical blocker | NOT STARTED |

## Dependency handling without skipping phases

The source numbers panel delivery before some engines those panels depend on. Preserve those phase numbers and scope; record a panel as IMPLEMENTED or BLOCKED until integrated behavior meets its criteria. A placeholder wallet button or zero-valued mock balance cannot satisfy Phase 4. Minimum OTP/reset email is part of Phase 2 acceptance; Phase 11 completes the broader communication system.

No decision to reorder phases or reduce business scope has been approved. If a future implementation plan proposes sequencing subwork differently, record the dependency reason and seek approval where business scope or acceptance changes.

## Phase report template

For each phase record:

1. Phase name/objective and authorized scope.
2. Requirements covered, with BR IDs and traceability updates.
3. Files created/modified.
4. Database/migration changes.
5. API/contract/codegen changes.
6. Frontend routes/actions/states changed.
7. Business rules implemented.
8. Tests executed and exact results/evidence.
9. Screenshots or other relevant evidence.
10. Known limitations and unresolved issues.
11. Security implications and dependencies.
12. Acceptance status, reviewer decision and authorized next phase.

List tests not run as **not run**. IMPLEMENTED does not mean ACCEPTED. Phase 0's report is [PHASE_0_REPORT.md](PHASE_0_REPORT.md).
