# Business Requirements

> Historical requirements. Use the [complete Airdrop Launchpad revision](../drop-connect/REQUIREMENTS.md) for current scope. In particular, old token labels/platform-only funding and earlier chain/panel proposals are superseded, not additional current requirements.

**Status:** Phase 0 documentation baseline accepted by the user on 2026-11-27. Requirement IDs map to the traceability matrix. “Must” below means required by the source, not already implemented. Open decisions and technical proposals remain unapproved.

## Identity and public experience

| ID | Requirement and acceptance expectation |
|---|---|
| BR-01 | Public website provides Home, About, campaign discovery/details, Projects, Supported Networks, How It Works, FAQ, Contact, Terms, Privacy, Financial Risk Disclosure, Login, and Registration. Routes resolve and no navigation/control is decorative. |
| BR-02 | Users register by email/password, verify email by OTP, log in/out, recover/reset passwords, manage secure sessions and account/security status. Expired/used tokens, excessive attempts, and revoked sessions are rejected. A wallet is not required at registration. |
| BR-03 | Profile, referral code/link, activity history, notification center, and security settings persist per user. One user cannot read or alter another user's private records. |
| BR-04 | Owners register, verify email, supply owner/organization information, and undergo administrative approval. Suspended/unapproved accounts cannot perform restricted owner actions. |
| BR-05 | Administrative access uses backend-enforced configurable roles/permissions, secure provisioning, MFA, revocation, and audited privilege changes. Suggested roles are Super Admin, Admin, Campaign Manager, Task Reviewer, Finance Manager, Blockchain Operator, Support Manager, and Read-only Auditor; the final permission matrix needs approval. |

## Campaign discovery, projects, and ownership

| ID | Requirement and acceptance expectation |
|---|---|
| BR-06 | Discovery lists published campaigns with search and filters by network, project, type, and status. Details disclose dates, limits, reward allocation, eligibility, Required/Optional Tasks, distribution and claim conditions. Joining and eligibility are checked by the backend. |
| BR-07 | Participant dashboard shows actual available/new/active/joined/completed campaign counts, task completion/pending verification, eligible/pending/claimable/claimed rewards, ALT balance, referral/network statistics, recent activity, and notifications. Undefined “new” window is not invented. |
| BR-08 | Approved owners create/edit only their own projects, upload logos/banners, manage descriptions/websites/social links/networks/token details, and submit projects for approval. Asset and URL inputs are validated. |
| BR-09 | Owners create/edit New Token and Existing Token Promotion campaigns with project, title, description, type, token/network, assets, dates, participant limits, eligibility, tasks, reward budget/allocation, distribution/claim conditions, and status. Invalid dates, budgets, ownership, and incompatible configurations are rejected. |
| BR-10 | Campaign workflow supports Draft → Submitted → Under Review → Approved → Scheduled/Published → Active → Completed/Expired, plus rejection, suspension, and cancellation with reasons/audit history. Owners cannot self-approve or publish unapproved campaigns. Post-approval edits need a decided reapproval policy. |
| BR-11 | Owners see only their own campaign counts, participants/activity, completed/pending tasks, eligible participants, allocation/distribution/pending claims, performance, and reports. Every read, export, and mutation is tenant-scoped. |

## Task engine and referrals

| ID | Requirement and acceptance expectation |
|---|---|
| BR-12 | Configurable tasks include Telegram, X, Instagram, Discord, YouTube, TikTok, Medium; website/click-through, external page and registration/OTP; daily tap/mining, cipher, daily Q&A, and other supported interactive types. Each stores instructions, Required/Optional designation, URL where relevant, verifier/settings, activation/window, reward configuration, status, timestamps, and retry/rejection history. |
| BR-13 | Verifiers support configured OAuth/APIs/bots, email OTP, authenticated callbacks/tracking, manual evidence review, and backend interactive validation. Missing integrations must be disclosed; manual review is an explicit workflow, not automatic success. Clicking alone is not verified completion. |
| BR-14 | Task transitions include Not Started, In Progress, Submitted, Pending Verification, Verified, Rejected, Failed, and Expired. Backend transitions, submission/verification history, retry handling, replay protection, and duplicate controls are testable. |
| BR-15 | A referred user qualifies only when all Required Tasks of the applicable campaign are verified by backend records. Optional Tasks do not block qualification and may earn configured rewards. Campaigns with no Required Tasks need an explicit policy before referral activation. |
| BR-16 | Unique codes/links track registrations, immutable qualified attribution, direct referrals, activity, qualification, reward history, and network information. Block self/circular referrals; flag duplicate/suspicious accounts; prohibit duplicate commissions. Correction policy, rates, levels, caps, and payout conditions are unresolved. |
| BR-17 | Referral commissions draw exclusively from the platform ALT pool. Project funds cannot be used. Funding shortfalls and qualification must not be conflated; no commission amount may be invented. |

## Rewards, wallets, and claims

| ID | Requirement and acceptance expectation |
|---|---|
| BR-18 | Project rewards remain linked to their campaign/project; ALT rewards remain linked to platform funding and separate treasury/allocation records. Ledger-derived balances reconcile independently. |
| BR-19 | Backend eligibility/calculation/allocation and authoritative ledger support pending, approved, claimable, claimed, failed, cancelled/reversed outcomes and history, duplicate prevention, reconciliation, and authorized audited adjustments. No balance is directly set by the browser. |
| BR-20 | Where the approved distribution contract supports it, partial claims preserve the remaining allocation. Concurrent claims cannot exceed the authorized claimable amount. |
| BR-21 | External wallet connection supports address/network identification, connection state, selection when multiple wallets are supported, ownership verification where required, and claim history. No user key custody or seed-phrase collection. |
| BR-22 | Modular adapters cover the proposed BNB Smart Chain, Ethereum, Polygon, Arbitrum One, Base, and Solana list, pending final approval. Solana is not treated as EVM. Each adapter handles RPC/configuration, wallet compatibility, token/contract integration, submission, monitoring, finality, indexing, and errors. |
| BR-23 | Claims require eligibility/conditions, verified wallet and network, a real transaction, successful execution evidence, expected event/recipient/asset/amount, required finality, and indexed evidence before success and ledger settlement. Submission alone is not success. |
| BR-24 | Claim operations handle pending, failed/reverted, duplicate, outage, insufficient gas, invalid wallet/network, confirmation delay, indexing delay, and reconciliation, with traceable states and no duplicate settlement. |

## Operations and communications

| ID | Requirement and acceptance expectation |
|---|---|
| BR-25 | Admin dashboard derives user/owner/project/campaign/participation/task statistics, ALT statistics, liabilities, claims, chain transactions, activity and security alerts from authoritative records, with on-chain evidence where relevant. |
| BR-26 | Admin searches/reviews users and activity/referrals/rewards/claims, handles reports, and suspends/reactivates permitted accounts. Owner approval/rejection/suspension, information review, activity and permissions are supported. |
| BR-27 | Admin reviews/approves/rejects projects/campaigns, validates tasks/budgets/rewards, suspends/edits with audit records, monitors participation, and handles disputes. Task reviewers examine evidence, approve/reject with reasons, and review automated failures/suspicious activity. |
| BR-28 | Authorized ALT/finance/chain operators manage token/pool/allocation records, treasury reports, liabilities, distribution, claims, reconciliation, network/RPC/contract settings, verification/finality/indexing/transaction failures. No signing secrets appear in UI/logs. |
| BR-29 | Append-only audit evidence records login/security events, account status, approvals, task decisions, reward/ALT/treasury adjustments, blockchain configuration, role changes, and legal content changes, including actor, action, target, time, reason, and correlation reference. |
| BR-30 | Configurable email provider/SMTP delivers verification/OTP, reset, security/login, campaign announcement/start/end/approval, task, reward, claim, referral, and platform announcements as configured. Templates, delivery state, retries/failures, limits, OTP expiry/attempts/resend cooldown and abuse protections are required. No delivery claim without a real configured delivery test. |
| BR-31 | In-app notifications persist with read/unread/history/preferences and admin announcements. User isolation, preference handling, and duplicate suppression are verified. |

## Legal, reporting, security, and delivery

| ID | Requirement and acceptance expectation |
|---|---|
| BR-32 | Admin-managed Terms, Privacy Policy, and Financial Risk Disclosure have versions, publication/effective dates, publication controls, acceptance/consent records, and audit logs. Draft text is not represented as legally approved. Qualified jurisdiction-specific review remains required. |
| BR-33 | User reports cover participation/tasks/referrals/ALT/project rewards/claims. Owner reports cover performance/participants/tasks/eligibility/rewards/claims. Admin reports cover growth/campaigns/tasks/referrals/ALT/project/treasury/chain/failures/security/audit. Actual records, date filters, authorized exports, and reconciliation are mandatory. |
| BR-34 | Backend authentication/authorization on every protected operation; input/output safety, CSRF where applicable, XSS/SQL-injection prevention, secure CORS, rate limits, validated uploads, secret hygiene, safe errors, audit, and fraud protections apply throughout. Production password policy must be strengthened; historical four-character minimum is not approved for public use. |
| BR-35 | HTTPS, restricted DB access, secure secrets, privacy/retention controls, access auditing, backup and tested recovery are required. Retention, RPO/RTO and infrastructure choices are pending. |
| BR-36 | Normalized relational design, foreign keys/indexes/constraints, migration history, precise financial values, immutable transactions, documented APIs with validation/idempotency/pagination/errors/logging, environment separation, health checks and CI checks are required. Redis is conditional, not a compulsory paid dependency. |
| BR-37 | White/blue professional UI works on desktop/tablet/mobile with accessible navigation/components, responsive dashboards, meaningful loading/empty/error/success states, sensitive-action confirmations, toasts, and functional search/sort/filter controls. No dead controls, dummy charts, fake statistics, or fake balances. |
| BR-38 | Unit/API/database/UI/browser/end-to-end, identity/role, referral/task/reward/claim/blockchain/email, security/load, restore, responsive/accessibility checks verify the integrated system. No unresolved critical/high defects; retain evidence, ledger reconciliation, and role-boundary results. |
| BR-39 | Deployment requires approved infrastructure, domain/DNS/HTTPS, isolated production DB/secrets/email/RPC, monitoring/alerts/backups, migration and rollback plans, smoke tests, launch checklist and operations documentation. Publishing and real funds/contracts require explicit authorization. Hosting mismatch is unresolved. |
| BR-40 | All 16 phases (0–15) remain in scope and ordered by dependencies. No phase is accepted just because it builds. Preserve documentation, migrations and detailed phase reports, without paid services, invented financial rules, or unapproved scope reduction. |

## Acceptance method

Each BR has an entry in the traceability matrix with a future verification method. Coverage here means a requirement has been documented, **not** that the feature works. Exact performance budgets, supported browsers/devices, policies, rates, contracts and provider choices remain in the decision register where the source does not supply values.
