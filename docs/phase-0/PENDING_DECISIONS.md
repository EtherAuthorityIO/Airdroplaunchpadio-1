# Pending Decisions

**Register status:** all entries OPEN; no choices below are approved by silence. Owner means who must supply/approve the decision, not an assigned account. Credentials must later use managed secrets/integration flows, never this file.

The user selected **“Accept baseline only”** on 2026-11-27. That accepts the Phase 0 documentation, not any decision in this register or Phase 1 implementation.

“Before phase” indicates the first affected work/acceptance gate. Decisions may remain open during Phase 0 if their blockers are explicit; architecture/hosting choices must be resolved before committing to that foundation.

| ID | Decision needed / options or required inputs | Decision owner | Blocks | Current position |
|---|---|---|---|---|
| D-01 | Hosting requirement: source requires independent VPS/cloud, Docker/Nginx/Ubuntu and eventual domain. Independent/self-hosted deployment is not offered here. Decide whether to approve Replit-hosted delivery with revised operations criteria or retain this as an unresolved requirement handled separately. | Product owner / infrastructure owner | Phase 1 hosting foundation and Phase 15 | OPEN — mismatch disclosed; starting Phase 0 is not approval of an alternative |
| D-02 | Frontend framework: source proposes Next.js; starter-compatible proposal is React/Vite with Express/TypeScript/PostgreSQL/Drizzle/OpenAPI. Confirm SEO/rendering needs and stack rather than replace framework silently. | Product owner / technical owner | Phase 1 | OPEN — proposal only |
| D-03 | Managed identity capability fit: exact email/password + email OTP/reset, session revocation, owner onboarding, admin MFA/recovery and data portability. Prefer a suitable managed provider; verify Clerk capabilities before selection. No custom local password system authorized. | Product owner / security owner | Phase 2 | OPEN |
| D-04 | Strengthened production password policy, recovery controls, session lifetime/idle timeout, MFA freshness and rate/attempt limits. Historical four-character minimum is not an acceptable unreviewed production policy. | Security owner / product owner | Phase 2 and public launch | OPEN — no numeric defaults invented |
| D-05 | Configurable email provider/SMTP (Resend is only a candidate), sender domain, delivery/bounce tracking, real test recipients, OTP expiry/attempt/resend limits and delivery SLO. Approve any cost separately. | Product owner / operations | Phase 2 minimum delivery, Phase 11 full delivery | OPEN |
| D-06 | Which social platforms can be verified through permitted APIs/OAuth/bots, provider scopes, bot/server permissions, quotas, data-retention/terms requirements; define transparent manual evidence alternatives per task. | Product owner / provider administrators | Phase 6 | OPEN — no automatic social verification promised |
| D-07 | Referral commission percentages, levels, caps, payout conditions/timing, rounding, correction policy after qualification and permitted referral-network visibility. | Product owner / finance / legal | Phase 7 commission implementation | OPEN — no rates/levels invented |
| D-08 | ALT supply, tokenomics/allocation, chain/contract/decimals, treasury/funding source, authorized operators, replenishment, insufficient-pool policy and approved reward programs. | Product owner / treasury / legal | Phases 7–8 and ALT chain integration | OPEN |
| D-09 | Campaign eligibility/limits/date/time semantics, cancellation/suspension/resume, post-approval edits/reapproval, task-revision applicability, expired/rejected/resubmission handling and effects on existing participants/rewards. | Product owner / operations | Phases 5–6 | OPEN |
| D-10 | Zero-Required-Task referral qualification; revoked verification/reward/commission treatment; task retry/appeal rules; daily timezone/reset/attempt/tap and cipher/Q&A validation rules. | Product owner / risk | Phases 6–7 | OPEN — do not treat an empty required set as automatically qualified |
| D-11 | Exact campaign reward formulas, per-task vs campaign rewards, allocation model/limits, eligibility snapshots, precision/rounding/dust, vesting/expiry, adjustment/reversal and partial-claim rules. | Product owner / finance | Phase 8 | OPEN |
| D-12 | Project funding and distribution contract model: escrow/custody boundaries, proof of funding, approvals, claim authorization, gas payer, refunds/unused funds, partial/batched distributions, audit/upgrade/pause control and liabilities. | Product owner / finance / contract/security counsel | Phase 5 budget finalization, Phases 8–9 | OPEN — no custody or signing service assumed |
| D-13 | Final supported network and wallet matrix; chain IDs/program/mint/contract identities, testnets, RPC/indexing providers, finality/reorg policy, approved deployed/audited contracts, wallet sharing/address change rules and evidence format. | Product owner / blockchain/security owner | Phase 9 | OPEN — BNB, Ethereum, Polygon, Arbitrum One, Base, Solana are candidates from source |
| D-14 | Operating jurisdictions, eligibility geography/age, KYC/AML need based on professional advice, legally approved Terms/Privacy/Risk text, consent/reacceptance, retention/deletion/legal holds. | Qualified legal advisers / product owner | Phase 12; earlier identity/data collection design and production | OPEN — no legal compliance approval claimed |
| D-15 | Infrastructure/environment isolation, monitoring/alerts/on-call, expected scale and load budgets, availability targets, backups/retention, encryption/access, recovery point/time targets and incident/rollback procedures. | Operations / security / product owner | Phase 1 operational design, Phases 14–15 | OPEN |
| D-16 | Final admin role/permission matrix, privileged provisioning, MFA/recovery/break-glass, approval thresholds/dual-control needs, adjustment/treasury/operator authority and auditor visibility. | Product owner / security / finance | Phase 2 core, Phase 10 complete | OPEN — suggested roles are not approved grants |
| D-17 | Support/dispute/appeal process, fraud indicators and review/escalation policy, communication preferences/security exemptions, announcement rules and acceptable evidence. | Product owner / operations / privacy | Phases 6–7 and 10–11 | OPEN |
| D-18 | Supported browsers/devices, accessibility conformance target, locales/languages, visual assets, performance budgets and evidence matrix. | Product owner / accessibility / technical owner | Phase 3 and Phase 14 | OPEN — white/blue and desktop/tablet/mobile are confirmed |
| D-19 | Exact metric definitions (“new”, “active”, “completed”, eligible vs claimable), report timezone/date boundaries, referral-network privacy, export formats/limits/retention and asset valuation (if any). | Product owner / finance / privacy | Phase 4 metric acceptance and Phase 13 | OPEN — no exchange rates or fabricated totals |
| D-20 | Owner organization model: one accountable owner vs multiple members, invitations/delegation, project transfer, required approval information/documents and sensitive-asset access. | Product owner / operations | Phases 2/5 | OPEN — multi-member organization is not silently added |
| D-21 | Public copy, FAQ/contact workflow, support destination, content publication ownership, approved logos/assets and supported-network messaging before integrations are live. | Product owner / operations | Phase 3 | OPEN — no false availability or dead contact form |
| D-22 | Idempotency record lifetime, webhook replay windows, job retry/dead-letter handling, public/private cache invalidation and whether measured need justifies Redis or another service. | Technical/security owner | Phase 1 design, affected integrations | OPEN — no paid dependency assumed |

## Decision recording format

For each approved decision append: ID; explicit choice and parameters; approver; actual approval date; affected requirements/phases; rationale; evidence/reference; superseded decision if applicable. Move resolved entries to a dated decision history while preserving their IDs and update dependent documents.

Do not store email credentials, SMTP secrets, RPC keys, wallet keys, seed phrases or signing credentials here.

## Recommended review order

1. Phase 0 baseline review is accepted as documentation only; its stated limitations and open decisions remain.
2. Resolve D-01 hosting and D-02 frontend stack before Phase 1 implementation is authorized.
3. Resolve identity/security/email and administrator permission gates before Phase 2.
4. Approve financial, verification and chain parameters before the corresponding dependent modules.

No need to invent tokenomics now to review the requirements baseline.
