# Airdrop Launchpad — Decisions and Input Gates

**Scope:** distinguish established choices from future inputs. No provider/permission work is duplicated and no missing financial/network setting is silently filled in. Gates are explicit prerequisites for their dependent implementation, not incomplete work in this documentation deliverable.

## Established choices and precedence

| Record | Choice and evidence | Effect |
|---|---|---|
| C01 | User: “Update the existing project” | Airdrop Launchpad revises the existing product; no new unrelated app/foundation |
| C02 | User: “Inside Admin panel (recommended)” | Exactly three panels; Super Admin role stays protected inside Admin with existing governance rights |
| C03 | User: “Partial claims, two attempts each” | Supersedes source §13's one-successful-claim restriction; two attempts per stable batch; no repayment |
| C04 | User token-symbol comment: “ALC” | Single planned platform/official symbol; no DCT/legacy symbol; no deployment/tokenomics implied |
| C05 | Revised source §§14/16 | Five equal referral levels funded/configured by the campaign, with separate task/referral allocation |
| C06 | Prior explicit hosting/framework approvals and Phase 1 acceptance | Retain Replit-hosted React/Vite + Node/Express + PostgreSQL; do not restart foundation |
| C07 | Prior “Approve this design” identity/recovery decision, later superseded in part by the user's direct authentication choices | Preserve role/recovery safeguards except use app-owned email/password with a six-character minimum and Clerk Google OAuth as an identity bridge only; do not use Clerk Managed Sign-in or Replit Auth |
| C08 | Prior routine-log clarification | Routine admin activity 15 days; sensitive security/financial/recovery evidence excluded |
| C09 | Revised source §§25/27 | Real website, Android and iOS delivery; one shared backend; mobile technology not yet approved |
| C10 | User supplied the Airdrop Launchpad brand kit and asked that it be used for project visuals | Use the supplied assets and documented palette, typography, logo/background variants and sizing/clear-space guidance |
| C11 | User selected the complete fifteen-network name set | Network names are selected; per-network identifiers, testnets, wallet/RPC providers, capabilities and execution policies remain open |
| C12 | User selected injected/browser-extension wallets | This applies to browser wallet connection; native wallet handoff/providers remain open |
| C13 | User chose app-owned email/OTP delivery through Hostinger SMTP and later restored Google sign-in | Hostinger handles app-owned email/OTP; Clerk is used only for Google OAuth identity; the TLS/authentication check does not confirm inbox receipt |

The source itself is retained unchanged, including its DCT/ALC and one-claim conflict, so the reconciliation is auditable. C02–C04 and the user-facing explanation of ALC govern this revision; they do not rewrite historical source evidence.

## Existing separately owned decisions

| Gate | Existing work / boundary | Required evidence before affected implementation |
|---|---|---|
| G-01 | Google provider configuration and separate MFA controls; earlier D-03/D-04 | Confirm Google is enabled independently in Development and Production. Other approved MFA/freshness/session/revocation controls remain separate and must not be inferred from this OAuth integration. |
| G-02 | Clerk for Google OAuth identity only; Hostinger SMTP for app-owned email/OTP (latest D-05) | Workspace integration is built, but provider enablement in each environment is unverified. Hostinger TLS and SMTP authentication passed in development; inbox delivery is unconfirmed. Sender-domain verification, actual recipient delivery, bounce/suppression/consent and delivery SLO remain open. |
| G-03 | Detailed subordinate-admin permissions; earlier D-16 | Approved grant/revoke matrix, sensitive-action/fresh-MFA/financial authority thresholds and tenant/report/support boundaries; Super Admin inside Admin |

Do not create another decision task to select the identity provider, email provider or admin permission matrix. Reuse the current task results and reconcile this package to their latest approved outcomes.

## Additional input gates, with exact affected scope

| Gate | Needed owner decision/input | Blocks / legacy reference |
|---|---|---|
| G-04 | Official campaign required-task definition/revision; zero-required behavior; disabled/expired/unavailable campaign gate revocation/resume treatment | DC-03/04/15/18; D-09/D-10/D-21 |
| G-05 | Stable batch/entitlement definition; counted-attempt event including wallet cancel/pre-broadcast error; broadcast/timeout/replacement handling; max unresolved execution; precise rounding/expiry/corrections | DC-11/12/13; D-11/D-12/D-22 |
| G-06 | Actual referral-token settlement, corrections, caps, and funding for accrued liabilities | DC-07/14/16; D-07/D-10/D-11/D-12 |
| G-07 | Solvency/capacity formula including referral liabilities and gas, low-balance threshold, exhaustion/completed transition, replenishment/resume, stale-observation limits and monitoring operations | DC-06/08/09/16; D-09/D-12/D-15/D-19 |

## Confirmed referral reward rule

- The configured referral amount is the total allocation for one referred participant, once per campaign.
- Qualification occurs when that participant first records a positive eligible campaign task reward.
- Divide the configured total into five equal level shares. Missing ancestors' shares are not reassigned.
- Any sub-unit remainder from division stays undistributed.
- The application records accrued obligations only. It does not claim to send tokens or verify a referral transfer until the campaign contract and settlement rules are supplied.
| G-08 | Per-network IDs/testnets/wallets/RPCs, finality/reorg/indexing, supported gas mechanism, actual supplied/audited token/distribution contract metadata and capabilities; the user has selected all fifteen network names | DC-09/10/11/12/17; D-08/D-12/D-13 |
| G-09 | Supported social verification/OAuth/bot/API permissions/terms/quotas, explicit click-only vs genuine social task, permitted evidence review, daily tapping timezone/occurrence/limits and revocation effects | DC-03/07/14; D-06/D-10/D-17 |
| G-10 | Automatic rank precedence and ties, permitted comparable benefit metric across assets, manual order rules, report metric/date/export definitions | DC-04/08/18; D-19 |
| G-11 | Chat mode/offline/Telegram handling, anonymous-query policy, support categories/operations/moderation/retention, notifications/marketing preferences and security exemptions | DC-02/21/22/23; D-17/D-21 |
| G-12 | Public activity privacy/consent/country granularity, allowed event types/redaction/age cutoff; frequency-window/maximum timing semantics while retaining specified 1–3/minute and five-second popup; latest-20 publication policy | DC-19; D-14/D-17/D-19 |
| G-13 | Jurisdiction/eligibility/age, qualified legal/privacy/consent text, sensitive-record retention/legal holds and account deletion; user protections for Gmail normalization/linking and suspicious-account review | DC-02/19/20/23; D-14/D-17 |
| G-14 | Native technology and supported OS/device/browser/a11y/language matrix; auth callback/app links, safe session storage, wallets, clipboard/accessibility and signed artifact/developer-account arrangements | DC-24/25/27; D-18 |
| G-15 | Scale/load/availability/freshness budgets, monitoring/on-call/recovery/restore/rollback controls, isolated environments and actual release/signing/domain/store approvals/costs | Launch/QA and all external execution; D-15/D-18 |
| G-16 | Owner/account model and post-approval edit/reapproval/locking/cancel/resume rules; wallet sharing, account-linking and pending-claim address changes | DC-02/05/06/11/20; D-09/D-13/D-20 |

The ALC symbol is settled for planning, but supply, network, asset identity, decimals, treasury operators and deployment are not. No addresses, token rates, legal approvals, RPC providers, signatures or financial defaults have been invented.

## Ambiguities reconciled without pretending new approval

- **Click and reward:** clicking updates actual visit/progress feedback; a follow/join reward needs genuine configured verification. Missing access is unavailable, not success. Any click-only reward definition needs explicit configuration.
- **Public and gated discovery:** approved project-owner campaigns appear in public discovery below the official campaign as requested; sign-in is still required to record task actions or claim.
- **Permanent official campaign vs date/status:** preserve the separate Airdrop Launchpad / ALC identity and highlighted location. Admin dates determine active/upcoming/completed status. A disabled campaign remains highlighted as paused, and task completion/claims are blocked until re-enabled.
- **Official campaign setup:** Admin must supply its network, campaign dates, tasks/links/rewards, distribution terms, and any real contract address before enabling it. Do not seed invented addresses, token rates, campaign links, rewards, or dates.
- **Two attempts vs infrastructure retry:** transport replay/status polling must not create another transaction or reset the batch. What consumes a counted attempt is G-05.
- **Reward comparison:** a greater numeric token quantity does not establish greater economic benefit across different assets. G-10 selects a truthful order metric.
- **“Actual error” vs privacy:** disclose actual safe error category/reference; raw secrets/stack/private data remain restricted.
- **Examples vs features:** 250/5, 100,000/1,000 and sample activity countries are examples, not seeded rates/users/events. Deposit/withdrawal example notifications do not authorize custodial wallet services.

## Approval boundary

The user accepted the revised baseline and authorized Phase 2 identity/authentication work on 2026-12-04. On 2026-12-14, the user explicitly authorized implementation in this workspace of the existing Airdrop Launchpad project tasks and their integration/testing work. This authorizes that requested development scope only; it does not authorize paid services, production publication, production schema/data changes, contract deployment or real-token execution. Before each external or production action, obtain explicit authorization and verify its required inputs.
