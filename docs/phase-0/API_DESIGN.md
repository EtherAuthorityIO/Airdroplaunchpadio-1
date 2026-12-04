# Proposed API Boundaries

> Historical API proposal, not implemented product endpoints. Use the [Airdrop Launchpad responsibility design](../drop-connect/DATA_API.md); old platform-token pool names/funding assumptions are not current API requirements.

**Status:** design only. No endpoints below have been implemented. This is not a claim that the starter health endpoint implements product behavior.

## 1. Contract conventions

- Proposed product prefix `/api/v1`; use artifact-aware routing in browser code. OpenAPI becomes the implementation contract before client/server changes; regenerate clients and validators after spec changes.
- Authenticated principal comes from a verified session/provider binding. Role, owner and user scope are server-derived.
- JSON request validation rejects unknown sensitive fields; quantities are integer base-unit strings, dates are UTC ISO-8601, IDs opaque.
- Lists accept bounded `limit`, stable `cursor`, documented filters and allowlisted sort fields; return `{ items, nextCursor }`.
- Errors use `{ error: { code, message, requestId, details? } }`, with safe field errors and no secrets/private existence disclosure.
- Proposed HTTP semantics: 400 invalid input, 401 no valid identity, 403 forbidden, 404 unavailable/not visible, 409 state/idempotency conflict, 422 unmet configured business conditions, 429 rate limit with retry guidance, 503 unavailable required dependency.
- Unsafe cookie-authenticated requests require CSRF defense. Webhooks use provider-specific signature authentication, not user-cookie CSRF tokens.
- Mutating financial/claim/verification commands accept a scoped idempotency key; persist request digest and result atomically. Same key/different payload conflicts. Retention duration is decided before implementation.
- Sensitive admin decisions require reason and, where policy calls for it, current MFA/step-up evidence. All decisions are audited.
- Async operations return 202 plus a status resource; “queued” is not success of email, export, verification or claim.

## 2. Resource boundary inventory

`{id}` and related placeholders are opaque IDs. Commands are proposals to be refined in OpenAPI after relevant decisions are approved.

| Group | Proposed operations | Access / backend requirements |
|---|---|---|
| Health | `GET /health/live`, `/health/ready` | Minimal public status; no environment/secrets dump |
| Authentication | `POST /auth/register`, `/auth/email/verify`, `/auth/email/resend`, `/auth/login`, `/auth/logout`, `/auth/password/forgot`, `/auth/password/reset`; `GET /auth/session`; `GET/DELETE /auth/sessions/{id}` | May delegate or redirect to chosen managed provider rather than duplicate its protocol. Preserve required user journey, expiry/replay/rate-limit rules and revocation |
| Admin identity | `POST /admin/provisioning`, provider-supported MFA enrollment/challenge/recovery flow | No public self-admin registration; authorized operator plus approved provisioning policy |
| User | `GET/PATCH /me/profile`; `GET /me/dashboard`, `/me/activity`, `/me/participations`; `GET/PATCH /me/security` | Current user only; no client-editable roles/status/balance |
| Public content | `GET /content/{slug}`, `/faqs`, `/networks`; `POST /contact` | Published content only; contact persistence/delivery contract and abuse limits require approved workflow |
| Public projects/campaigns | `GET /projects`, `/projects/{id}`, `/campaigns`, `/campaigns/{id}` | Approved/published visibility only; network/project/type/status/search/date filtering; no private owner data |
| Participation | `GET /campaigns/{id}/eligibility`; `POST /campaigns/{id}/participants`; `GET /me/campaigns/{id}` | Authenticated; backend eligibility, dates, capacity and unique membership; concurrent-safe join |
| Task | `GET /campaigns/{id}/tasks`; `GET /me/tasks`, `/me/tasks/{id}/history`; `POST /tasks/{id}/submissions`; `GET /submissions/{id}` | Submission payload contains evidence/answers, never verified status/award; approved task revision, attempt/window and participant scope enforced |
| Verification | `POST /verification/{provider}/start`; `POST /webhooks/verification/{provider}`; `GET /submissions/{id}/verification` | OAuth state/PKCE where relevant, authenticated callbacks, replay/correlation protection, configured adapter; unavailable is explicit |
| Interactive tasks | `POST /tasks/{id}/attempts` | Backend challenge/answer/occurrence validation; approved tap limits, timezone/reset and reward rules |
| Owner onboarding | `POST /owner/applications`; `GET/PATCH /owner/profile`; `GET /owner/approval` | Verified user, own application; approved status gates privileged operations |
| Owner projects | `GET/POST /owner/projects`; `GET/PATCH /owner/projects/{id}`; `POST /owner/projects/{id}/submit` | Owner-scoped create/edit/submit only; no approval permission |
| Assets | `POST /owner/assets/upload-intents`; `POST /owner/assets/{id}/complete`; `GET /owner/assets/{id}` | Validated owned project/campaign association, allowed content/size and private object authorization |
| Owner campaigns | `GET/POST /owner/campaigns`; `GET/PATCH /owner/campaigns/{id}`; `POST /owner/campaigns/{id}/submit`; draft task configuration under `/owner/campaigns/{id}/tasks` | Both campaign types and full configuration validation; no unapproved publish or silent revision substitution |
| Owner analytics | `GET /owner/dashboard`; `GET /owner/campaigns/{id}/participants`, `/analytics`, `/rewards`; `POST /owner/reports/exports` | Owner scope applied to lists, aggregates, asynchronous workers and downloadable outputs |
| Referral | `GET /me/referral`, `/me/referrals`, `/me/referrals/qualifications`, `/me/referrals/rewards` | Code/link/attribution/direct/network data within approved privacy scope; no arbitrary attribution patch after qualification |
| Rewards | `GET /me/rewards`, `/me/reward-ledger`, `/me/reward-allocations/{id}` | Ledger-derived, per asset/funding domain; no public mutation to balances or eligibility |
| ALT pool / project funding | `GET /admin/alt-pools`, `/admin/alt-pools/{id}/transactions`; `POST /admin/alt-pools/{id}/adjustments`; `GET /owner/projects/{id}/funding` | Finance permission and approved funding model; adjustments linked/audited, no direct history overwrite; real funding actions require explicit separate authorization |
| Wallets | `GET/POST /me/wallets`; `POST /me/wallets/challenges`, `/me/wallets/{id}/verify`; `DELETE /me/wallets/{id}/connection` | Chain-aware ownership and one-use domain/session-bound challenges; disconnect does not delete claim evidence |
| Claims | `POST /claims`; `GET /me/claims`, `/claims/{id}`; `POST /claims/{id}/transaction-references` | Claim request contains allocation ID, amount and verified wallet; server derives chain/asset and validates conditions/reservation; supplied hash is investigated, never trusted as success |
| Blockchain operations | `GET /admin/networks`, `/admin/transactions`, `/admin/claims`, `/admin/indexing`; `PATCH /admin/networks/{id}`; `POST /admin/reconciliation-runs` | Chain-operator permission, safe public config only, secret references managed outside API responses; reasons/audit for changes |
| Admin users/owners | `GET /admin/users`, `/admin/users/{id}`, `/admin/owners`; `POST /admin/users/{id}/status-decisions`, `/admin/owners/{id}/decisions` | Appropriate reviewer/status permission; no generic edit-all endpoint |
| Admin projects/campaigns | `GET /admin/projects`, `/admin/campaigns`; `POST /admin/projects/{id}/decisions`, `/admin/campaigns/{id}/decisions` | Allowed transition/revision/reason validated; publication cannot bypass approval |
| Manual review | `GET /admin/task-submissions`; `POST /admin/task-submissions/{id}/decisions` | Task reviewer, evidence access and stale-decision/concurrency check; append history |
| Finance | `GET /admin/reward-liabilities`, `/admin/treasury`, `/admin/reconciliation`; `POST /admin/reward-adjustments` | Finance-specific authority and approved correction/approval thresholds; separate asset/pool reporting |
| Roles / settings | `GET /admin/roles`, `/admin/permissions`, `/admin/settings`; role/permission grant/revoke commands; validated settings version commands | Super-admin or explicit grant authority, step-up where required; deny privilege escalation; secrets never returned |
| Reports/security/support | `GET /admin/dashboard`, `/admin/security-events`, `/admin/reports`, `/admin/support-cases`; `POST /admin/support-cases/{id}/decisions`; `POST /reports/exports`; `GET /exports/{id}` | Date filters, stable scope, audit; expiring private export retrieval rechecks authorization |
| Notifications | `GET /me/notifications`; `PATCH /me/notifications/{id}`; `GET/PATCH /me/notification-preferences`; `POST /admin/announcements` | Recipient scope and read-state-only updates; admin announcement permission; persisted source idempotency |
| Email operations | `GET /admin/email-deliveries`; `POST /admin/email-deliveries/{id}/retry`; `POST /webhooks/email/{provider}` | Operations permission, authenticated provider callbacks, no OTP/token payload exposure, bounded retry |
| Legal | `GET /legal/{type}`, `/legal/{type}/versions/{version}`; `POST /me/legal-acceptances`; admin draft/version/publication commands under `/admin/legal` | Immutable published versions; acceptance stores server time/version; publication permission and separate legal sign-off |
| Audit | `GET /admin/audit-events`; `POST /admin/audit-exports` | Auditor/explicit permission, scoped redacted views; no update/delete API |

## 3. Representative contracts

### Join
`POST /campaigns/{id}/participants`: no supplied user/owner ID; response includes participation ID, campaign/revision and server status. Reject suspended user, inaccessible/inactive campaign, failed eligibility and exhausted capacity. Repeated successful join returns the existing membership.

### Task evidence
`POST /tasks/{id}/submissions`: `{ evidence?, answer?, occurrenceId?, challengeId? }` with verifier-specific schemas. Response includes submission ID and actual state (for example Pending Verification). A click or uploaded screenshot is evidence awaiting review, not proof in itself. Evidence file references must belong to the submitter.

### Claim
`POST /claims`: `{ allocationId, walletId, amountBaseUnits }` with idempotency key. Response includes claim ID, reservation amount, state, network/asset and transaction authorization details where available. Never accept `success`, `verified`, recipient overrides, contract overrides or balances from the caller.

### Administrative decision
`POST /admin/campaigns/{id}/decisions`: `{ revisionId, expectedVersion, decision, reason }`. Verify permission, MFA policy, state and exact reviewed revision. Stale/concurrent review conflicts, not last-write-wins approval.

### Ledger output
Return per-asset `{ assetId, networkId, fundingDomain, pendingBaseUnits, claimableBaseUnits, claimedBaseUnits }` derived from authoritative records and agreed status semantics. No invented exchange-rate conversion or combined token “total.”

## 4. External and asynchronous contracts

Email/social integrations, storage, RPC/contract adapters and managed identity require explicit capability/configuration checks before activation. Store provider event IDs, signature-validation results and redacted evidence references. Retryable provider/network errors preserve durable state and do not create duplicate verification/issuance.

Claim monitors expose pending confirmation/indexing/reconciliation distinctly. The client may poll an owned status resource or use an authorized event stream later; neither mechanism can set server success.

No OpenAPI/codegen changes occur in Phase 0. The implementation sequence will formalize and version these proposals, then generate clients/validators before frontend integration.
