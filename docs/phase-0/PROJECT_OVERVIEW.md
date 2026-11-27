# Airdroplaunchpad.io — Project Overview

> Historical baseline. The [Drop Connect revision](../drop-connect/README.md) now governs planning, subject to its user acceptance. Explicit later panel/claim/token decisions supersede conflicting wording here; accepted foundation evidence remains unchanged.

**Tagline:** Discover. Participate. Earn.  
**Baseline status:** ACCEPTED — user selected “Accept baseline only” on 2026-11-27.  
**Scope of this document package:** Phase 0 documentation. The user subsequently approved the hosting/framework choices and authorized Phase 1 foundation work only. Publication, purchases, real contracts/funds and later phases remain unauthorized.

## 1. Authority and evidence

The source is the uploaded **AIRDROPLAUNCHPAD.IO — Complete Project Overview, Business Requirements & Phase-Wise Development Blueprint**, 1,523 lines. Section references in this package refer to that document. The preserved copy is:

`../../.local/conversation-workspace/files/attached_assets/Pasted--AIRDROPLAUNCHPAD-IO-Complete-Project-Overview-Business_1795757730372.txt`

The user explicitly chose **“Start fresh with Phase 0.”** Earlier discussions mentioned by the source are not available here. No claim has been made to have reviewed them. The existing repository is a starter, not an accepted implementation of this product.

The source remains authoritative for business scope. This package organizes and interprets it; it does not approve missing financial parameters or silently replace requirements.

## 2. Product and audiences

A global, database-driven crypto campaign ecosystem connects:

1. **Participants:** discover campaigns, complete genuinely verified tasks, qualify for rewards, manage external wallets, and claim eligible allocations.
2. **Project owners:** obtain approval, manage their own projects and campaigns, fund/configure project rewards, and monitor authorized participants and reports.
3. **Administrators:** review owners/projects/campaigns/submissions, manage permissions and operations, reconcile rewards and blockchain evidence, and audit sensitive actions.

The end product includes the public website and all three panels. A landing page, mockup, or collection of disconnected dashboards cannot satisfy acceptance.

## 3. Confirmed constraints

- Professional white-and-blue identity, responsive desktop/tablet/mobile interfaces, accessible navigation.
- Real persisted records, working backend actions, and explicit loading/empty/error/success states.
- Wallet connection is not required to register.
- All Required Tasks must be verified for referral qualification; Optional Tasks never block it.
- Platform referral rewards come only from the ALT pool, never owner campaign funds.
- Project rewards and ALT rewards have separate accounting and provenance.
- The backend, not browser-provided values, determines verification, eligibility, amounts, and claim outcomes.
- No fabricated balances, social verification, email delivery, blockchain transactions, or success states.
- External non-custodial wallets only; never collect seed phrases or user private keys.
- No invented tokenomics, commission rates, contract addresses, payout formulas, or funding rules.
- No paid service, production publication, real contract use, or movement of real funds without explicit authorization.
- Preserve source, migration history, documentation, audit evidence, and phase acceptance records.

## 4. Delivery boundaries

| Boundary | Position |
|---|---|
| Current work | Requirements, rules, traceability, architecture, entity/relationship design, API boundaries, roadmap, and pending decisions |
| Not being implemented now | UI, auth, schema/migrations, integrations, campaign/reward engines, wallets, contracts, deployments |
| Approved foundation stack | React/Vite + TypeScript frontend, Node/Express modular backend and PostgreSQL; explicitly approved instead of the source's suggested Next.js frontend |
| Approved hosting change | The user explicitly approved Replit-hosted delivery in place of independent VPS/cloud/Docker hosting. See D-01 |
| External dependencies | Email, social APIs/bots, RPCs, contracts, wallet compatibility, monitoring, legal review; none configured or represented as working |
| Prior implementation | No product code intentionally reused or assumed correct |

## 5. Reading order

1. [Business requirements](BUSINESS_REQUIREMENTS.md) — scope and measurable expectations.
2. [Business rules](BUSINESS_RULES.md) — invariants and failure behavior.
3. [Traceability matrix](REQUIREMENT_TRACEABILITY_MATRIX.md) — requirement IDs, source sections, phases, evidence.
4. [System architecture](SYSTEM_ARCHITECTURE.md) — proposed modules, trust boundaries, dependencies.
5. [Database design](DATABASE_DESIGN.md) — logical entities, relationships, constraints.
6. [API design](API_DESIGN.md) — proposed resource boundaries and security contracts.
7. [Phase roadmap](PHASE_ROADMAP.md) — all phases and acceptance gates.
8. [Pending decisions](PENDING_DECISIONS.md) — unresolved issues and when each blocks work.
9. [Phase 0 report](PHASE_0_REPORT.md) — delivered evidence and limitations.

## 6. Acceptance responsibility

The user accepted the Phase 0 documentation baseline only on 2026-11-27. That acceptance did not approve technical proposals or implementation. Their subsequent “Approve and start Phase 1” answer separately approved D-01/D-02 and authorized Phase 1. Other decisions remain open as recorded in the register. Each phase must demonstrate its criteria and receive acceptance before dependent phases are declared complete.

No later phase is complete because a scaffold exists, a page renders, or a build succeeds.
