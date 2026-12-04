# Logical Database Design

> Historical logical model. The [Airdrop Launchpad data/API design](../drop-connect/DATA_API.md) supersedes old token/funding and single-allocation assumptions and adds stable partial-claim batches, actual mobile clients and revised communications/activity requirements. No product schema is changed by the revision.

**Status:** proposed logical relational model. No schema, migrations, database provisioning or data changes were performed. Physical types, migrations and query plans follow in the relevant accepted implementation phase.

## 1. Conventions and financial precision

- Opaque primary IDs, UTC timezone-aware timestamps, explicit foreign keys and validated lifecycle values.
- Index foreign keys and common ownership/status/date lookups; use stable cursor ordering.
- Token quantities use integer base units with asset-specific approved decimals; transmit large quantities as decimal strings, never JavaScript floating-point numbers.
- Proposed PostgreSQL storage: `numeric(78,0)` with nonnegative checks for quantities, covering EVM uint256 and Solana u64 values; ledger signed deltas may be negative under balanced posting rules. Validate each chain's actual bounds.
- Asset identity is `(network, contract/program/mint or explicitly declared native asset)`; symbols are labels, not unique financial identities. ALT contract/network/decimals remain undecided.
- Financial rows carry asset and funding domain; different tokens/chains are not summed into a fake common balance.
- Financial records, approvals, verification and audit history are immutable to ordinary application roles. Use explicit linked corrections/reversals, not destructive edits or cascade deletes.

## 2. Entity catalog and relationships

| Entity | Purpose / important relationships and constraints |
|---|---|
| users | Local identity and account status; unique provider/subject mapping and normalized email according to approved identity policy. No custom password fields unless separately approved. |
| user_profiles | One-to-one user display/profile preferences; non-security-critical profile data separated from identity. |
| user_sessions | User/provider session mapping or local application-session references and revocation metadata; exact need depends on chosen provider, not a second auth system. |
| email_verifications | Local reference/status metadata for provider email challenges if needed; provider owns secrets when supported. If application challenge handling is approved, store only securely hashed challenges with expiry/attempt/cooldown/consumption state. |
| password_resets | Optional local provider flow references only; do not duplicate managed provider token/password storage. |
| roles, permissions | Unique configurable role/permission catalog. |
| role_permissions, user_roles | Many-to-many grants, unique pairs, actor/grant/revoke evidence. Permission changes audited. |
| project_owners | One owner organization/profile linked to an accountable user; approval/status and organization details. Multi-member organizations are unresolved, not silently assumed. |
| projects | Belongs to owner; metadata/network/token references and current approved revision pointer. Ownership is enforced through owner relationships. |
| project_assets | Project-owned validated object metadata, storage reference, type/size and validation state; no public raw private-object paths. Campaign assets may reuse a validated asset entity with explicit ownership linkage rather than duplicate binaries. |
| campaigns | Belongs to project; type, lifecycle, dates, limits and approved configuration revision pointer. |
| campaign_revisions | Immutable snapshots of approved task/eligibility/reward/claim configuration; current and submitted revisions remain distinguishable. Prevent post-approval policy substitution. |
| approval_decisions | Owner/project/campaign revision decisions, reviewer, reason and timestamps; validated target reference and immutable history. |
| campaign_tasks | Belongs to campaign revision; type/verifier/required flag/configuration/reward policy reference/window/activation. |
| campaign_participants | Unique user/campaign membership with applicable revision, joined time and eligibility snapshot/evidence. |
| task_submissions | Participant/task/attempt evidence and state; repeated daily task occurrence key avoids blocking valid later occurrences. |
| task_verifications | Append-only decisions linked to submission, verifier/method, reason/evidence and time; provider event replay keys are unique within provider scope. |
| referral_codes | Unique normalized code belonging to user; code lifecycle and attribution lookup. |
| referral_relationships | User-to-referrer edge with source code/time; no self-reference, one effective attribution under approved policy, graph cycle protection in transactional service. |
| referral_qualifications | Unique referred participant/campaign policy scope, required-task revision and evidence; linked to relationship. |
| reward_policies | Versioned approved calculation/eligibility/cap/rounding references; unconfigured policies cannot issue rewards. No rates seeded here. |
| blockchain_networks | Network family/chain identity, public configuration and adapter type; secrets referenced by managed configuration, not persisted RPC credential values. |
| token_assets | Network asset identity and validated decimals; no invented ALT contract or supply. |
| funding_pools | Distinct PLATFORM_ALT or PROJECT funding source; project ID required for PROJECT, forbidden for PLATFORM_ALT; approved asset association. |
| reward_allocations | Participant/beneficiary, campaign or qualification source, approved policy, pool/asset, amount and eligibility lifecycle. Unique issuance source prevents duplicates. |
| ledger_accounts | Asset/pool/beneficiary/account-purpose partitions for auditable allocation, reservations, settlement and corrections. |
| ledger_transactions | Immutable business transaction header with source/idempotency/correlation and linked reversal reference. |
| reward_ledger | Immutable entries belonging to ledger transaction/account, precise signed quantity and source evidence. Balanced postings enforced transactionally per asset/funding domain. |
| wallets | User-linked network-family address/public identifier and verification state; chain-aware normalization. Do not lowercase Solana addresses. Shared-wallet/account policy awaits approval. |
| wallet_challenges | User/session/domain/chain-bound one-time ownership challenges, expiry and consumed marker; never private keys. |
| claims | Allocation, verified wallet, network, requested base-unit amount, reservation and state; unique scoped client request key. |
| claim_allocations | Only needed if approved batching draws from multiple allocations; unique claim/allocation pair and per-allocation quantity. Not required for initial single-allocation claims. |
| blockchain_transactions | Network transaction identifier, submission/receipt/finality/error metadata; unique network/hash or signature. |
| claim_transactions | Links claim to attempts/transactions without assuming one hash means one claim; unique association and explicit attempt state. |
| blockchain_events | Transaction/event index or Solana instruction/event identity, block/slot, normalized asset/recipient/quantity and canonical/finality evidence; unique chain event key. |
| notifications | Recipient, type/payload reference, read state, creation and unique source event key. |
| notification_preferences | Unique user/channel/type preferences; security-critical delivery exemptions need policy approval. |
| email_logs | Recipient reference, template/version, outbox link, provider ID and delivery state; redact sensitive payloads. |
| email_delivery_attempts | Append-only attempt results and safe failure reasons linked to email log; no OTP/reset tokens in logs. |
| outbox_events | Atomically recorded domain event/command, scoped uniqueness, scheduling and processing state. |
| job_attempts | Worker lease/checkpoint/retry/failure metadata tied to outbox/work item for durable recovery. |
| legal_documents | Document type and current published version pointer. |
| legal_document_versions | Immutable document content/hash, version, publication/effective dates and approval status. |
| legal_acceptances | User, immutable version, accepted time and minimized approved evidence; unique user/version/acceptance kind as appropriate. |
| audit_logs | Append-only actor/service, action, target, reason, correlation and redacted changes/evidence. |
| admin_settings | Validated versioned non-secret operational settings and approval metadata. Never a generic bypass for financial rules. |
| support_cases | Reports/disputes with scoped subject, assigned staff, status and review history; evidence visibility constrained. |
| risk_signals | Restricted fraud/security indicators with review result and approved retention; do not assume an indicator alone proves abuse. |
| export_jobs | Requester/scope/filter snapshot, authorized report job state, expiring private output reference and audit trail. |

### Avoiding duplicate accounting tables

The source names `alt_pool_transactions` and `project_reward_transactions`. The proposal represents both through funding-scoped `ledger_transactions`/`reward_ledger` and offers those names as read-only views if useful. A second writable history would create reconciliation ambiguity. This is a proposed normalization choice, not permission to merge ALT and project funds; the domains remain explicitly separate.

Similarly, provider-owned email/password/session internals are not duplicated merely to reproduce table names in the source's initial entity list.

## 3. Relationship diagram

```mermaid
erDiagram
    USERS ||--o| USER_PROFILES : has
    USERS ||--o{ USER_SESSIONS : holds
    USERS ||--o{ USER_ROLES : receives
    ROLES ||--o{ USER_ROLES : grants
    ROLES ||--o{ ROLE_PERMISSIONS : contains
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : assigned
    USERS ||--o{ PROJECT_OWNERS : accountable_for
    PROJECT_OWNERS ||--o{ PROJECTS : owns
    PROJECTS ||--o{ PROJECT_ASSETS : stores
    PROJECTS ||--o{ CAMPAIGNS : runs
    CAMPAIGNS ||--o{ CAMPAIGN_REVISIONS : versions
    CAMPAIGN_REVISIONS ||--o{ CAMPAIGN_TASKS : defines
    CAMPAIGNS ||--o{ CAMPAIGN_PARTICIPANTS : admits
    USERS ||--o{ CAMPAIGN_PARTICIPANTS : joins
    CAMPAIGN_PARTICIPANTS ||--o{ TASK_SUBMISSIONS : submits
    CAMPAIGN_TASKS ||--o{ TASK_SUBMISSIONS : attempts
    TASK_SUBMISSIONS ||--o{ TASK_VERIFICATIONS : reviewed
    USERS ||--o{ REFERRAL_CODES : owns
    USERS ||--o{ REFERRAL_RELATIONSHIPS : referred_user
    REFERRAL_RELATIONSHIPS ||--o{ REFERRAL_QUALIFICATIONS : qualifies
    CAMPAIGN_PARTICIPANTS ||--o{ REFERRAL_QUALIFICATIONS : establishes
    REWARD_POLICIES ||--o{ REWARD_ALLOCATIONS : governs
    FUNDING_POOLS ||--o{ REWARD_ALLOCATIONS : funds
    TOKEN_ASSETS ||--o{ FUNDING_POOLS : denominates
    BLOCKCHAIN_NETWORKS ||--o{ TOKEN_ASSETS : identifies
    FUNDING_POOLS ||--o{ LEDGER_ACCOUNTS : partitions
    LEDGER_ACCOUNTS ||--o{ REWARD_LEDGER : posts
    LEDGER_TRANSACTIONS ||--|{ REWARD_LEDGER : contains
    USERS ||--o{ WALLETS : verifies
    WALLETS ||--o{ WALLET_CHALLENGES : proves
    REWARD_ALLOCATIONS ||--o{ CLAIMS : consumed_by
    WALLETS ||--o{ CLAIMS : receives
    CLAIMS ||--o{ CLAIM_TRANSACTIONS : attempts
    BLOCKCHAIN_TRANSACTIONS ||--o{ CLAIM_TRANSACTIONS : evidences
    BLOCKCHAIN_NETWORKS ||--o{ BLOCKCHAIN_TRANSACTIONS : records
    BLOCKCHAIN_TRANSACTIONS ||--o{ BLOCKCHAIN_EVENTS : emits
    USERS ||--o{ NOTIFICATIONS : receives
    USERS ||--o{ NOTIFICATION_PREFERENCES : configures
    OUTBOX_EVENTS ||--o{ EMAIL_LOGS : dispatches
    EMAIL_LOGS ||--o{ EMAIL_DELIVERY_ATTEMPTS : retries
    OUTBOX_EVENTS ||--o{ JOB_ATTEMPTS : executes
    LEGAL_DOCUMENTS ||--|{ LEGAL_DOCUMENT_VERSIONS : versions
    LEGAL_DOCUMENT_VERSIONS ||--o{ LEGAL_ACCEPTANCES : accepted
    USERS ||--o{ LEGAL_ACCEPTANCES : records
    USERS ||--o{ SUPPORT_CASES : reports
    USERS ||--o{ EXPORT_JOBS : requests
    USERS ||--o{ RISK_SIGNALS : evaluated
```

Supplementary relationships: approval decisions reference one validated owner/project/campaign revision; audits/settings reference the responsible user/service; verification/reset metadata reference users/provider flows. They are omitted from the central diagram to avoid an unreadable set of audit edges. Conditional `claim_allocations` is not part of the single-allocation baseline.

## 4. Constraints and transaction boundaries

- Nonnegative allocation/reservation/claim quantities; positive movement quantities; end after start; participant limit either explicitly unbounded or positive.
- A ledger transaction balances per asset and funding domain before commit; source posting uniqueness and immutable funding ownership prevent cross-pool misuse.
- Allocation reservations plus confirmed settlement cannot exceed the approved amount. Lock relevant rows for concurrent claim requests.
- Unique user/campaign admission plus capacity lock prevents duplicate joins and overbooking.
- Composite foreign keys or equivalent validated transactional constraints ensure task/submission/participant revision consistency and allocation/pool/asset consistency.
- Exact referral graph acyclicity requires transactional graph checks; a simple foreign key cannot enforce it.
- Approved immutable revisions are referenced by participation/qualification/calculation evidence; task edits cannot silently alter historical qualification.
- Callback/event uniqueness uses provider/network-scoped identifiers, not a global hash assumption.
- Operational deletes must not cascade into financial, claim, consent or audit evidence. Privacy-driven anonymization follows the legally approved retention policy.

## 5. Migration, reporting and recovery plan

Phase 1 establishes reviewed versioned migrations, clean-database and upgrade tests, pre-migration backups, compatibility checks and rollback/recovery procedures. No migration is included in Phase 0.

Indexes initially target ownership joins, public campaign status/start/end, task review queues, participant task lookup, source-idempotency keys, ledger account/time, claim state/time, transaction network/identifier, unread notifications and audit time/target. Actual query plans and load targets determine refinements.

Reports read authoritative records or reconciled rebuildable projections. Financial exports carry asset/pool provenance; evidence must distinguish on-chain confirmed distributions from merely allocated liabilities. RPO/RTO and retention are unresolved.
