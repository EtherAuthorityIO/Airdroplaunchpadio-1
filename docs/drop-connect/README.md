# Airdrop Launchpad — Revised Development Baseline

**Delivery:** revised requirements baseline accepted by the user on 2026-12-04.
**Implementation authorization:** Phase 2 identity/authentication work is authorized. Later phases, paid provisioning, production publication and real-token execution remain separately gated.
**Existing foundation:** Phase 1 remains accepted; its historical verification is not a test of the revised product.

## Authority and reading order

1. Explicit subsequent user decisions take precedence over conflicting uploaded wording.
2. The [original project requirements](../../attached_assets/Pasted--DROP-CONNECT-PROJECT-DEVELOPMENT-REQUIREMENTS-Project-_1795762698814.txt), sections 1–27, revise the **existing** product. The current brand is Airdrop Launchpad (airdroplaunchpad.com).
3. This package reconciles that source with retained safety and identity decisions. It is a proposed development baseline, not evidence that its features work.
4. The [earlier baseline](../phase-0/PROJECT_OVERVIEW.md) and [accepted foundation report](../phase-1/PHASE_1_REPORT.md) remain historical evidence. Their conflicting names, funding rules, panel count and chain candidates are not current requirements.

Read [requirements](REQUIREMENTS.md), [rules](RULES.md), [traceability](TRACEABILITY.md), [architecture](ARCHITECTURE.md), [data/API responsibilities](DATA_API.md), [roadmap](ROADMAP.md), [decisions and prerequisites](DECISIONS.md), then [reconciliation report](REPORT.md).

## Confirmed reconciliation

| Topic | Current requirement | Superseded wording |
|---|---|---|
| Product | Airdrop Launchpad updates this existing project; retain its foundation | Creating another product or restarting its foundation |
| Platforms | Website plus actual Android and iOS apps, one shared backend and business logic | Treating responsive web alone as delivery of all platforms |
| Panels | Exactly three: User, Project Desk, Admin | Four separately presented role panels |
| Super Admin | Protected fully privileged role inside Admin; manages subordinate accounts and grants | A fourth Super Admin panel; no removal of its governance rights |
| Entry | Common login with three panel choices; choice never grants a role | Independent public administrative entry links |
| Symbol | ALC is the single planned platform/official-campaign symbol | DCT and legacy ALT platform labels |
| Claims | Partial claims; two attempts per claim batch; later unpaid entitlements remain claimable | One successful claim for the wallet's entire campaign |
| Referrals | Five levels, equal shares of the configured campaign referral amount, funded by that campaign | Platform-only referral treasury funding |
| Chains | The user selected all fifteen network names; TRON, BNB Smart Chain, Ethereum, Avalanche and Polygon are explicitly required | Treating the old EVM/Solana candidate list as the approved matrix |
| Contracts | Owner-supplied contracts; real configuration and integration structure required | Invented deployed addresses or fake token-claim success |

The answer for token naming was the free-text comment **“ALC”**, not a selected form option. The user was told it would be used as the single symbol; this package preserves that interpretation for review. Project owners still enter their own project's real token name/symbol/address; ALC is not forced onto third-party campaign assets.

## Retained constraints

- Replit-hosted React/Vite, Node/Express and PostgreSQL foundation stays accepted. No VPS/Docker-hosting substitution is pending.
- The [approved identity/recovery policy](../phase-0/IDENTITY_RECOVERY_DECISION.md) remains intact except the explicitly superseded four-panel presentation. Provider access/capability, email and permission decisions are separately owned work.
- Super Admin's full application rights never bypass wallet consent, financial invariants, evidence or audit. Public registration cannot create an administrator.
- Fifteen-day cleanup applies to routine admin activity only, never automatically to sensitive security, recovery or financial evidence.
- No keys, seed phrases, weak bootstrap passcodes, identifying bootstrap account details or provider credentials appear in this package.
- No fake statistics, delivered emails, verified social actions, contract balances or successful claims. Every visible action must have its real backend behavior and state feedback.
- Use the supplied Airdrop Launchpad brand kit for project visuals, following its palette, typography, logo variants and clear-space/minimum-size guidance.

## Completion boundaries

Coverage means every source section has a requirement, responsibility, platform applicability and planned measurable check. It does not mean those checks passed against a product. Unspecified values have explicit input gates before their dependent development, not made-up defaults.

This documentation deliverable is complete when the consistency/coverage checks pass and the self-contained review is delivered. The user accepted the revised baseline and authorized Phase 2 on 2026-12-04; this does not authorize later phases or production release.

Non-conflicting originally requested capabilities are retained explicitly, not silently removed because the revised source is shorter. The report includes a complete 40-row legacy-to-current crosswalk; suggested/unapproved providers, networks, roles and financial values do not become approved through that crosswalk.
