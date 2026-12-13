# Airdrop Launchpad — Architecture and Platform Responsibilities

**Status:** proposed domain design over the accepted foundation; no application changes in this task.

## Shared backend, three applications

Retain the accepted React/Vite website, Node/Express modular API, PostgreSQL/Drizzle and OpenAPI-generated clients/validators. Use one domain backend for website, Android and iOS. Actual mobile applications are required; a responsive website, iframe or “coming soon” control is not mobile delivery.

Mobile technology is an input decision, not an already approved stack. A shared native codebase is a proposal only; whichever implementation is chosen must preserve platform-specific identity/deep-link/wallet/clipboard behavior and all applicable panel flows. Do not create a new unrelated product or replace the existing web artifact.

## Trust boundaries and modules

Browser / Android / iOS → validated API and verified identity → application-owned authorization → transaction/domain modules → PostgreSQL histories/ledger/outbox.

External identity, email/social providers, object storage, user wallets and chain RPC/contracts are separate untrusted boundaries. Verify callbacks, signatures, scope, replay and domain correlation. External calls are not a single atomic DB transaction; use reservations, durable work and reconciliation.

| Responsibility group | Backend ownership | Client responsibility |
|---|---|---|
| Identity | Provider subject/environment binding, current grants/status, canonical identity, owner approval, OTP/security policy | Three-choice common entry, verification/link/Google/password/recovery/MFA UX |
| Discovery | Official gate, approval, campaign lifecycle/filter/search/sort and permitted published projection | Upper scenario, highlighted official row, lower categorized cards/timer |
| Projects | Owner scope, metadata/assets/token/network references, revisions, approval/lock history | Project Desk forms and actual submit/edit outcomes |
| Tasks | Definitions, required-task gate evaluation, genuine verifier/visit tracking, tapping occurrences, reward-source evidence | Links/instructions/reward/status; never write verification |
| Referrals | Graph, five-level attribution, approved qualification and equal-share policy, unique campaign-funded issuance | Airdrop Panelist network/history, not client-calculated money |
| Accounting | Precise asset-scoped liabilities, funded allocations, immutable postings, reservations, reconciliation | Display attributed task/referral/claim values and their actual states |
| Chains | Fifteen-network registry, adapter capabilities, contract validation, on-chain observations and finality/indexing | Correct-network wallet consent and explicit gas/transaction confirmation |
| Claims | Stable batches, entitlement snapshot, two-attempt enforcement, transaction correlation and once-only settlement | Show partial amount, history, pending/retry/error without resetting counts |
| Operations | Admin commands, subordinate grants, audit, official campaign, settings and scheduling | Permission-aware controls within one Admin panel |
| Communications | Contact/subscription registry, email outbox/delivery, in-app notifications, chat/query history and authorization | Recipient inbox, feedback, internal chat or explicit Telegram handoff |
| Activity/reports | Privacy-safe real-event projection, frequency policy, latest 20, scoped aggregates/exports | Five-second popup, consistent updates, actual reports |
| Legal/security | Approved consent/privacy/retention, abuse review, redaction, server-side audit | Clear disclosures and copyable safe correlation details |

## Identity decisions retained

Preserve the approved role, recovery, and privilege safeguards in the [identity/recovery decision](../phase-0/IDENTITY_RECOVERY_DECISION.md), except where the user later explicitly changed the provider and password-length choices: Airdrop Launchpad now uses app-owned email/password authentication with a six-character minimum, plus Clerk Google OAuth only as an identity bridge. Do not use Clerk Managed Sign-in or Replit Auth.

The six-character password minimum supersedes the earlier 15-character requirement. Other approved security targets remain unchanged: breach-rejected passwords; mandatory authenticator and single-use backup-code admin MFA; sensitive-action MFA freshness within five minutes; 24-hour/30-minute maximum/idle session controls with stricter eight-hour/15-minute admin access; five failed attempts/account and 20/IP per 15 minutes, then 15-minute cooldown; current revocation checks. This login slice does not claim those separate controls are fully implemented.

Emergency recovery still needs both authorized hosting/provider administration control and a separate offline recovery secret/verifier, audited reset, explicit session revocation, consumed/rotated recovery material and fresh MFA enrollment before access. Email alone, a repository copy or an admin role is not recovery authorization.

Only panel presentation and the later user-directed authentication changes supersede the earlier decisions: the Super Admin role lives inside Admin, alongside User and Project Desk entries; Google OAuth is an explicitly selected identity bridge. Do not claim that Google's provider configuration is enabled in Development or Production until it is checked in the respective environment.

Existing work separately owns email/sender compatibility, actual managed-provider feature/access/entitlement checks and the detailed permission matrix. Historical “not configured/access unavailable” observations in that decision are dated evidence, not a fresh status check by this task.

## Durable workflows and concurrency

- Write domain state, required audit and outbox events atomically; no correctness-critical money or attempt count solely in memory.
- Lease durable balance/email/verification/claim-monitoring jobs with bounded retries, source uniqueness and recoverable checkpoints.
- Five-minute monitoring carries observation timestamps/block/freshness; no promise that an outage produces a new observation every five minutes.
- Public activity rate selection is distinct from financial event retention: skip popup publication above the configured rate, not the source ledger/audit event.
- Bounded, authenticated event streams or polling may update clients. Choose transport after mobile background behavior and load targets are approved; no new paid cache/queue is assumed.

## Chain and contract interfaces

EVM-family and TRON integrations must not share unsafe address/signature assumptions. The remaining ten networks determine additional adapter families. Each approved network declares identity, address validation, wallet compatibility, token precision limits, gas/resources, submission, receipt/events, finality/reorg, indexing and supported partial/referral distribution semantics.

Configuration validation and an attached address are not proof of audited/supplied contract compatibility. Keep configuration ready and test real adapters against authorized testnets when inputs exist; require separate contract/fund approval before real-token transactions.

## Privacy, errors and retained foundation

Preserve HTTPS, safe session storage/HttpOnly cookies where used, SameSite/CSRF protection for cookie-authenticated mutations, exact-origin CORS, request/rate limits, input/output validation, parameterized queries, XSS-safe output, validated upload size/type/content, SSRF-safe external destinations and redacted secrets. Native clients cannot bypass these API controls; final native storage/identity SDK details require the approved platform decision.

Separate routine 15-day admin activity from restricted sensitive security/financial/recovery audit. Define public country/event redaction and contact consent before publishing personal activity. No raw recipient email, wallet or identifying financial data is automatically public.

Client errors contain safe failure category/message, retry guidance and request/job reference; restricted diagnostics are server-side. Copy must work with platform clipboard rules and report denial honestly.

Do not mutate the accepted foundation migrations or rewrite its verification history to claim Airdrop Launchpad features. Environment isolation, secret management, safe logging and readiness controls remain the base; current runtime health has not been re-tested in this documentation task.
