# Proposed System Architecture

**Decision status:** proposal, not approved implementation. Hosting, frontend framework, identity provider and external dependencies remain open.

## 1. Repository observations and reuse policy

The visible starter has a pnpm/TypeScript workspace, Express API service, PostgreSQL/Drizzle library, OpenAPI/codegen libraries and a component sandbox. These are scaffolding, not accepted product capabilities. Only the package manifest, repository guide and directory inventory were inspected for Phase 0; no product, security or runtime review is claimed. No prior product implementation was deliberately reused.

The proposed implementation uses the existing workspace conventions to reduce unnecessary replacement: a React/Vite web artifact, a Node/Express modular monolith, PostgreSQL/Drizzle migrations, and OpenAPI-generated request/response/client validation. The source instead **proposes** Next.js. D-02 must approve the choice; Next.js is not silently discarded.

## 2. Context and trust boundaries

```mermaid
flowchart LR
    P[Participant / Owner / Admin browser] --> W[Public website and role panels]
    W --> A[API boundary: validation, session, permissions, CSRF, limits]
    I[Managed identity provider - decision pending] --> A
    A --> M[Domain modules / transaction services]
    M --> DB[(PostgreSQL / immutable histories / outbox)]
    M --> S[Private asset storage]
    DB --> J[Durable job workers]
    J --> E[Configured email / social verification providers]
    J --> C[EVM adapter / Solana adapter]
    C --> R[Approved RPCs and contracts/programs]
    U[External user wallet] --> R
    W --> U
    E --> H[Authenticated webhook boundary]
    H --> M
```

All arrows crossing provider/wallet/browser boundaries carry untrusted inputs. Provider signatures are authenticated; results still require correlation, replay protection and domain validation. A user wallet signature is not proof of a task, reward, or successful claim.

## 3. Module ownership and boundaries

| Module | Owns | Depends on |
|---|---|---|
| Identity/access | Local identity mapping, account status, sessions/provider binding, owner onboarding, role grants | Approved identity provider, minimum email delivery, audit |
| Projects/assets | Owner-scoped project metadata, validated assets and approval revisions | Identity/access, storage, audit |
| Campaigns | Configuration, revision approval, lifecycle, eligibility and capacity | Projects, access, task definitions, reward policy validation |
| Task engine | Definition registry, attempts/submissions, verification adapters and history | Campaign revision, identity, provider adapters, audit |
| Referrals | Attribution graph, qualification and approved commission policy execution | Identity, verified tasks, ALT allocations |
| Rewards/treasury | Separate funding pools, allocation, immutable ledger/reservations/reconciliation | Approved policies, referrals/campaigns, audit |
| Wallets/chains/claims | Ownership challenges, chain adapters, transaction evidence, claim state/finality | Identity, reward reservations, RPC/contracts, jobs |
| Operations/admin | Permission-scoped review, disputes, settings and administrative commands | Domain services; no direct ledger bypass |
| Communications | Transactional outbox, templates, email delivery attempts, in-app notifications | Identity/preferences and domain events |
| Legal | Immutable document versions/publication, acceptance/consent evidence | Access, audit, legal approval |
| Reporting | Tenant/user-scoped projections and exports | Authoritative domains and verified chain data |
| Audit/security | Security events, immutable sensitive-action trail, abuse signals | Request/job correlation and approved retention controls |

A modular monolith is proposed initially to keep cross-domain financial transactions atomic. Modules do not mutate each other's tables arbitrarily; domain commands expose validated operations. Splitting services is not necessary to fulfill scalability and would add operational risk before measured demand.

## 4. Core data flows

### Campaign participation
Approved owner/project → approved campaign revision → scheduler checks publication conditions → public discovery → authenticated eligibility/capacity check → one participant record → configured task submission → real automated validation or explicit manual review → durable verification event.

### Referral and reward
Verified Required Tasks → unique qualification → approved commission policy/funding check → ALT allocation/ledger posting in one transaction → outbox notification. Optional Tasks are evaluated independently. Project campaign rewards use only their project funding domain.

### Claim settlement
Wallet ownership + correct chain → validate allocation and claim conditions → lock/reserve claim amount → user explicitly authorizes transaction → record durable transaction reference → adapter verifies execution/event/finality → index unique event → atomically settle ledger/claim and enqueue notification. A worker crash must not cause a second issuance or settlement.

## 5. Identity decision

Prefer a managed identity provider with application-owned authorization. The source explicitly requires email/password, email OTP, resets, sessions and admin MFA; capability-fit evidence is required before selecting Clerk or another approved provider. Do not silently replace the requested flow with only social login or Replit-only sign-in. Do not create a custom password store as a shortcut. Local users/roles/owner approvals/consents remain application domain records regardless of provider.

Provider subject-to-local-user mapping, verified-email synchronization, suspension and session revocation, administrative MFA freshness, account recovery, export/deletion, and dependency outage behavior must be designed before Phase 2. No provider is connected in Phase 0.

## 6. Transactions, events, concurrency

- Use database transactions, row locks/serializable operations where needed and unique constraints for capacity, reward issuance and claims.
- Write domain changes, required audit entries and durable outbox messages atomically.
- Workers lease durable jobs, checkpoint progress, retry with bounded backoff and retain terminal failures for operators.
- External calls cannot be in a single DB transaction: use reservations and explicit reconciliation states, not pretend “exactly once” network delivery.
- Authenticate webhooks over their raw payload; reject expired/replayed callbacks according to provider contracts.
- Introduce Redis only for an approved demonstrated cache/queue/rate-limit need. Financial correctness never depends on a disposable cache.
- Cache public metadata carefully; scope private caches by principal/tenant. Invalidate financial/report projections from authoritative events.

## 7. Security and privacy baseline

HTTPS; secure HttpOnly cookies where sessions use cookies; appropriate SameSite/CSRF protections; tight CORS; validated requests; parameterized queries; safe output encoding; deny-by-default authorization; per-operation rate limits; upload size/type/content checks; SSRF-safe external URL/callback handling; encrypted transport and restricted storage; no credentials in logs/responses.

Audit events are append-only to application roles with restricted database privileges. Privileged database operators remain a trust boundary: export/retention/access controls and tamper-evident archival need operational design. Do not claim a table alone makes audit logs tamper-proof.

Use minimal personal data and evidence; define retention/deletion/legal-hold treatment before production. Financial audit evidence and legal acceptance retention may conflict with deletion requests; qualified policy review is needed.

## 8. Environments and operations

Development, staging and production must have isolated databases, secrets, storage namespaces, provider applications, RPC/network configuration and callback URLs. Migrations are reviewed/versioned; data migrations, backward compatibility, backup and rollback are rehearsed.

Health endpoints distinguish liveness and readiness without leaking secrets. Structured request/job logs use correlation IDs, redaction and access restrictions. Metrics cover errors/latency, queue delay/retries, provider delivery/verification failures, pending claims/indexing lag, reconciliation mismatches and security events.

No resource sizes, service subscriptions, SLO numbers, RPO/RTO values or retention periods are invented. D-01 and D-14/D-15 gate operational commitments. Docker/Nginx/Ubuntu VPS deployment in the source is not offered here; this proposal does not equate Replit hosting with that requirement.

## 9. Phase dependency conflicts to manage openly

- Phase 2 OTP/reset acceptance needs **minimum real email delivery** before the broader Phase 11 communications rollout.
- Phases 4/5 panels depend on Phase 6 tasks, Phase 8 reward accounting and Phase 9 wallet/claims. UI coverage can be IMPLEMENTED earlier but not ACCEPTED as complete until those dependencies work.
- Phase 6 may establish required-task evaluation contracts; Phase 7 owns full referral qualification/commission implementation.
- Legal page routes in Phase 3 cannot be represented as production-approved legal content before Phase 12 and legal sign-off.
- Security, audit and isolation start at Phase 1; Phase 14 validates the integrated product rather than introducing them at the end.

Keep all phase numbers. Build shared contracts as needed, record partial states accurately, and do not declare dependent phases complete prematurely.
