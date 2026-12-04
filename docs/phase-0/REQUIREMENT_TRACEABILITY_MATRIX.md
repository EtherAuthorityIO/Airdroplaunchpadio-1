# Requirement Traceability Matrix

> Historical original-source traceability. The [Airdrop Launchpad matrix](../drop-connect/TRACEABILITY.md) maps all 27 revised sections and W/A/I applicability. Prior evidence below is not revised-product or native-app acceptance.

**Source:** uploaded blueprint, numbered sections 1–17.  
**Status:** full product requirements are not yet implemented or accepted. The Phase 1 foundation subset is now implemented and locally verified as described below; other functionality remains documented only.  
**Interpretation:** phases list where work is introduced and verified; a later integration dependency prevents early acceptance of an incomplete dependent feature.

| ID | Source sections | Implementing / verifying phases | Planned evidence / acceptance check |
|---|---|---|---|
| BR-01 | 11 phase 3, 17 | 3, 12, 14 | Route/link inventory; public pages and legal-version routing; contact action test |
| BR-02 | 2A, 7, 10, 11 phase 2 | 2, 11, 14 | Register without wallet; OTP/reset expiry, attempt/replay/cooldown tests; logout/revoke tests |
| BR-03 | 2A, 11 phase 4 | 4, 7, 11, 14 | Profile/activity/referral/notification persistence and cross-user denial |
| BR-04 | 2B, 11 phases 2/5 | 2, 5, 10, 14 | Owner verification/approval/suspension state tests |
| BR-05 | 2C, 10, 11 phases 2/10 | 2, 10, 14 | Approved permission matrix; MFA/provisioning/revocation and negative authorization tests |
| BR-06 | 2A, 11 phases 3/4 | 3, 4, 6, 14 | Search/filter/details tests; server eligibility/capacity/concurrent join checks |
| BR-07 | 2A, 9 | 4, 7, 8, 13, 14 | Dashboard fixture counts reconcile to source queries/ledgers with correct asset grouping |
| BR-08 | 2B | 5, 10, 14 | Owner project CRUD/approval and asset/URL validation; ID-guessing denial |
| BR-09 | 2B | 5, 6, 8, 14 | Both campaign types; all fields; date/limit/budget/ownership validation |
| BR-10 | 2B, 2C | 5, 6, 10, 14 | Approved transition table tests; unapproved publication denied; reasons and revision audit |
| BR-11 | 2B, 9 | 5, 13, 14 | Owner report/count/export isolation and allocation/claim reconciliation |
| BR-12 | 2A, 3 | 6, 14 | Task-type/configuration matrix; repeatable-task timezone/attempt tests after decisions |
| BR-13 | 3 | 6, 11, 14 | Each configured verifier contract test; unavailable and manual-review paths |
| BR-14 | 2A, 3 | 6, 14 | Valid/invalid transition, resubmission, duplicate/race/replay history tests |
| BR-15 | 2A, 4 | 6, 7, 14 | Required complete/partial; Optional incomplete; revision/zero-required policy cases |
| BR-16 | 4 | 7, 14 | Attribution/link/code persistence; self/cycle/concurrent graph/duplicate tests and correction audit |
| BR-17 | 4, 5 | 7, 8, 14 | Cross-funding rejection, approved-rate/cap tests, funding-shortfall policy and ledger evidence |
| BR-18 | 4, 5 | 8, 14 | Separate ALT/project pools and independently reconciled statements |
| BR-19 | 5, 12, 13 | 8, 14 | Approved formula vectors; ledger immutability, reversal, reconciliation, duplicate/concurrency tests |
| BR-20 | 5 | 8, 9, 14 | Contract-supported partial claim/remainder and simultaneous claim tests |
| BR-21 | 2A, 6, 10 | 4, 9, 14 | Wallet connect/select/disconnect; ownership challenge replay/network mismatch tests; no-key handling review |
| BR-22 | 6, 11 phase 9 | 9, 14 | Approved chain/wallet matrix; EVM and Solana adapter contract/finality/indexing tests |
| BR-23 | 6, 17 | 9, 14 | Authorized testnet transactions; receipt/event/recipient/asset/amount/finality/indexed evidence; no synthetic success |
| BR-24 | 6 | 9, 14 | Failure/outage/insufficient gas/reorg/delay/restart/duplicate/reconciliation scenarios |
| BR-25 | 2C | 10, 13, 14 | Admin aggregates reconcile to records and verified chain evidence |
| BR-26 | 2C | 10, 14 | Search/review/status/report actions; owner approval/rejection; permission and audit tests |
| BR-27 | 2C, 3 | 6, 10, 14 | Campaign/project/reviewer decisions, reason requirements, disputes and fraud-review records |
| BR-28 | 2C, 5, 6 | 8, 9, 10, 14 | Restricted pool/finance/chain operations; no secrets in UI/logs; treasury reconciliation |
| BR-29 | 2C, 10, 13 | 1, 2, 5–12, 14 | Append-only audit/access tests; actor/target/reason/correlation coverage across sensitive commands |
| BR-30 | 7 | 2 minimum, 11 full, 14 | Approved real provider delivery; OTP security; outbox retry/bounce/failure/template/rate-limit tests |
| BR-31 | 7 | 4, 11, 14 | Persistent in-app read/unread/preferences/announcements, isolation and duplicate controls |
| BR-32 | 8, 11 phase 12 | 12, 14, 15 | Immutable legal versions and acceptance references; publish/audit controls; separate legal approval evidence |
| BR-33 | 9 | 13, 14 | Date-filter/export authorization and source reconciliation for all three audiences |
| BR-34 | 10, 13 | 1–14 continuously | Authorization/CSRF/XSS/SQLi/CORS/upload/rate-limit/reset/fraud checks and approved password policy |
| BR-35 | 10, 11 phases 1/14/15 | 1, 14, 15 | Transport/DB access/secret controls; approved retention policy; measured backup/restore drill |
| BR-36 | 11 phase 1, 12, 13 | 1, throughout, 14 | Clean install/migrations/typecheck/build/health checks; schema/API documentation; precise ledger tests |
| BR-37 | 11 phase 3, 14 | 3–13, 14 | Agreed desktop/tablet/phone/browser matrix; keyboard/a11y and all visible action/state checks |
| BR-38 | 11 phase 14, 17 | 14 | Full critical journey suite, no unresolved critical/high defects, security/load/restore evidence |
| BR-39 | 11 phases 1/15, 15, 17 | 1 foundation, 15 launch | Approved hosting alternative; explicit publication/funds approval; domain/HTTPS/email/RPC/monitoring/restore/rollback evidence |
| BR-40 | 11, 15–17 | 0–15 | Phase reports and explicit acceptance history; decision approvals; no skipped phase or hidden scope reduction |

## Detailed acceptance scenario index

- **AUTH:** registration, email verification, login/logout/reset, revoked sessions, MFA, wrong role and suspended account.
- **CAMPAIGN:** discovery → detail → eligible join; owner draft → submission → independent admin approval → scheduling/publication.
- **TASK:** required and optional completion using configured verification; rejected/retried evidence; unavailable verifier; malicious client values.
- **REFERRAL:** registration attribution → required-only qualification → approved funded ALT commission once; self/cycle/correction checks.
- **REWARD:** approved formula → allocation → immutable ledger → liability/availability reconciliation; disjoint ALT/project provenance.
- **CLAIM:** wallet ownership → authorized transaction → successful verified final evidence → indexed settlement; partial/reverted/pending/duplicate/reorg alternatives.
- **OPERATIONS:** admin role restrictions, immutable audit trail, notification/email delivery, published legal version acceptance.
- **QUALITY:** responsive/keyboard/navigation/empty/error states, accurate reports/exports, load targets, restore and rollback drill.

Each scenario must eventually link to actual test names/results and evidence in the relevant phase report. This document intentionally contains no fabricated pass results or blockchain identifiers.

## Phase 1 foundation evidence

See [the Phase 1 report](../phase-1/PHASE_1_REPORT.md). BR-36's foundation, precise schema constraints, migrations, health, API contracts, logging, errors, type/build and CI configuration are implemented. Foundation subsets of BR-34 (safe HTTP/configuration), BR-35 (secret handling and environment controls), BR-37 (responsive/readiness states), BR-39 (approved manual-delivery configuration) and BR-40 (decision/phase evidence) are verified.

These subsets do not make the complete product-wide requirements accepted: no authentication, admin audit, domain ledger, production environment or launch capability is falsely claimed by the foundation results.
