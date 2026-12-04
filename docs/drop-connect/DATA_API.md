# Airdrop Launchpad — Data and API Responsibility Design

**Status:** logical design only. No tables, migrations, routes, OpenAPI/client generation or runtime settings are changed by this task. Product routes below are proposals under `/api/v1`, not available endpoints.

## Data model and integrity

IDs are opaque; timestamps are timezone-aware UTC with approved display/occurrence policies. Network/contract/native-asset identity determines money, not the ALC symbol. Quantities are integer base-unit strings at the API and sufficiently bounded exact integers/decimals in storage; no JavaScript float accounting or invented asset decimals.

| Entity group | Responsibility and critical relationships |
|---|---|
| identities, profiles, canonical_email_keys | Unique provider subject/environment; original verified address vs provider-appropriate canonical collision key; selected country; no custom password/OTP plaintext |
| owner_profiles, grants, permissions | Approved accountable owner, protected Super Admin/Admin grants, current revocation; no panel-choice privilege |
| contacts, subscriptions, consent_events | Registry links both registered and subscribed contacts without duplicate sends; consent/channel/security exceptions and suppression history |
| projects, assets, approval_decisions | Owner-scoped metadata/logo/banner/validated URLs, token/network, reviewed revisions, reasons/locks/status |
| campaigns, revisions, official_campaign | Immutable applicable config; dates, task/referral allocations, gas payer, official identity/placement/announcements; approval before visibility |
| campaign_participants, access_gate_evidence | User/campaign uniqueness; authoritative official required-task revision and gate decision/evidence |
| tasks, visit_events, submissions, verifications | Genuine link click separate from task verification/earned reward; daily occurrence keys and evidence history |
| referral_links, referral_edges, qualifications | Unique link, unlimited direct referrals, up-to-five ancestry, no self/cycle, source-event policy/revision |
| assets, funding_pools, reward_policies | Network/token identity; campaign-scoped task/referral liabilities; official campaign separately attributed even if symbol matches |
| entitlements, ledger_transactions, ledger_entries | Unique task/referral issuance source; beneficiary/asset/pool; append-only balanced postings and linked corrections |
| wallets, ownership_challenges, wallet_change_authorizations | User/network verified address; expiring one-use challenge and email-OTP replacement authorization; no keys |
| claim_batches, batch_entitlements, claim_attempts | Stable batch and frozen quantities; count ≤ 2 under approved counting policy; retries cannot recreate same batch/entitlements |
| reservations, chain_transactions, settlement_events | Persist unsettled/unknown outcomes; unique network/hash/event; final evidence posts at-most-once settlement |
| network_configs, contract_attachments, gas_configs | Approved families/capabilities, token/distribution addresses and versioned validation; managed secret references only |
| balance_observations, funding_events | Observed chain/block/time/freshness; separate deposited/allocated/reserved/distributed/available and gas data |
| notifications, delivery_records, delivery_attempts | Recipient read state and event uniqueness; email provider evidence/states without OTP/body secret logging |
| conversations, participants, messages, queries | User/owner/Admin scope, campaign references/category/history/state and authorized replies |
| activity_events, public_activity_projection | Real source-event reference, approved country/redaction/publication state, frequency policy and latest-20 selection |
| site_settings, social_links, sort_overrides | Validated versioned URLs, official placement, Admin order and live-activity configuration |
| routine_admin_activity, sensitive_audit | 15-day routine retention separately enforceable from sensitive security/financial/recovery evidence |
| reports, exports, legal_versions, acceptances | Authorized filters/metric versions, private expiring export references; immutable approved legal/consent evidence |
| outbox, work_leases, idempotency_records | Atomic source commands, scheduled jobs, bounded recovery, digest-bound duplicate prevention |

### Core relationships

User → owner profile → project → campaign → approved revision → tasks/participants → verified source event → entitlement → batch reservation → attempt/transaction → final indexed settlement.

User → referral edge → up to five qualifying ancestors → campaign-funded referral entitlements. Each entitlement retains the exact task/referred-user source and approved policy revision.

User → conversation participant → query/messages; event → recipient notification/email/publicly redacted projection. Public projection never implies unrestricted access to the source event.

### Constraints and concurrency

- Foreign keys plus validated transaction boundaries enforce user/owner/project/campaign/revision/asset relationships; private reads/exports/jobs derive ownership from principal.
- Unique canonical identity, participant membership, referral source, task occurrence, entitlement issuance, idempotency digest and chain event enforce replay/race safety.
- Lock batch/entitlement/reservation rows before counted attempt or payout; sum of reserved plus settled quantities cannot exceed approved entitlement and solvent campaign capacity.
- Stable batch identity is durable across platforms, refreshes and request keys. The batch-to-entitlement quantity mapping prevents one entitlement appearing in duplicate unpaid executions.
- Do not delete financial/security/claim evidence through cascades or routine cleanup. Corrections are linked authorized entries, not overwrites.
- Network-aware address rules: TRON/EVM/future-family normalization and signature domains require the approved adapter; no blanket lowercase or universal wallet format.

## API groups and backend enforcement

| Group | Proposed operations | Authorization / invariant |
|---|---|---|
| Identity | Register/login/logout/session; email link/OTP/Google start/callback; password/reset/MFA/recovery through provider-supported flows | No password-store duplication, no admin self-registration; current session/grants and abuse policy |
| Me | Profile/country/security, user dashboard, own notifications and subscription preferences | Current user only; no writable role/status/money |
| Discovery | Official campaign, campaign lists/details/search/network filters and activity | Approved public projection plus user gate where applicable; anonymous visibility policy must be resolved |
| Owner | Project/asset forms, campaign configure/submit/revision edit, funding details, analytics/export | Derived owner scope; validation, approval/lock/version and report isolation |
| Tasks | Task details/links, visit tracking, submit evidence/interactive attempt, verification status/provider callbacks | Never accept verified status/reward from client; callback signature/replay and source evidence |
| Referrals | Own referral link, five-level network, qualification/reward history | Privacy-scoped graph; no arbitrary parent rewrite or commission write |
| Wallets | Network wallets, challenge/verify, request/verify email OTP for address replacement | Current subject/session/network binding; replays rejected; pending-claim protection |
| Rewards/claims | Own unpaid entitlements; prepare/get batch; authorize attempt; transaction reference; owned claim/history | Backend amount/asset/recipient, stable batch and two-attempt count, wallet consent and final proof |
| Funding/contracts | Owner contract attachment/status, token/gas funding observations and capacity; Admin review/config | Real supported network/contract only; no exposed signing/RPC secrets; no invented balances |
| Admin | Users/owners/projects/campaigns/grants/approvals/locks/official campaign/order/settings/monitoring | Permission, version/reason, fresh MFA as approved, append-only sensitive audit |
| Email/notifications | Contact registry, templates/sender/delivery, authorized send, dashboard notifications and provider callbacks | Compatibility with managed auth, consent/suppression/security exceptions, real delivery/replay evidence |
| Support | Conversations/messages/category queries; configured Telegram destination | Participant/staff scope on stream/read/write/export; external redirection clearly labeled |
| Footer/activity | Validated configured social links, publication frequency, latest 20 actual activities | Permissioned config; public redaction/consent, no private source access |
| Reports/audit/legal | Scoped metrics/exports, routine vs sensitive audit views, immutable legal versions/acceptances | No implicit financial/grant privilege, exports recheck access; separate retention/legal approval |

## Representative contracts

`PrepareBatch({ entitlementIds, walletId })` → server-derived batch ID, asset/network/recipient, precise unpaid quantity, gas arrangement, freshness/expiry and state. Server resolves entitlement ownership, campaign/gate/eligibility/funding; requests cannot set `verified`, `amountEarned`, `claimSuccess` or recipient/contract overrides.

`AuthorizeAttempt(batchId, idempotencyKey, expectedVersion)` → approved wallet transaction instructions or safe unavailable/conflict/limit result. Identical replay returns prior outcome; changed payload under the same key conflicts. Server enforces counted-attempt policy atomically; a supplied transaction hash is only a verification hint.

`ClaimStatus(batchId)` → actual pending/confirmed/failed/reconciling state, counted attempts, safe error/reference and retry guidance. No success until a unique expected final indexed event has settled that batch.

`OwnerCampaignUpdate(id, expectedRevision, changes)` → validated draft/reapproval/locked result with reason; cannot silently replace participants' financial rules or approval evidence.

`PublicActivity` → approved event type/country where permitted, safe display time and source-derived identifier. Never return registered emails, wallet addresses, private conversation content or a fictional “someone” event.

## Cross-platform and asynchronous contracts

Use the same business endpoints and generated data types for web/Android/iOS. Native auth callback/deep-link return, wallet handoff and secure session storage must be selected and verified rather than hardcoded as browser-only assumptions.

Pagination uses bounded limits/stable cursors; financial inputs are validated exact strings. Errors expose safe code/message/reference/allowed field details, with Copy support in every client. Financial commands use scoped durable idempotency keys and payload digests.

External effects use the transactional outbox, authenticated callbacks, source uniqueness, lease/retry history and explicit terminal failures. Provider accepted email is not delivered email; transaction broadcast is not claim success. Transport, retention windows and job SLOs remain gated until approved.
