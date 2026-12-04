# Airdrop Launchpad — Business and Security Rules

**Status:** required invariants and proposed enforcement/test specifications, not executed product tests.

| Rule | Required invariant | Enforcement and measurable negative case |
|---|---|---|
| R01 | Exactly three panels; Super Admin is a role in Admin | Selecting a panel cannot grant access; a normal user selecting Admin receives denial, not a new role |
| R02 | Verified identity and current permission govern protected operations | Server validates subject/environment, account/owner status, MFA/session/grants; revoked or wrong-tenant requests fail |
| R03 | Registration is wallet-independent and abuse-resistant | Verified email/link/OTP/Google flows; canonical Gmail collision locked transactionally; unrelated-provider addresses not merged |
| R04 | Official required tasks gate other listings | Evaluate backend evidence per applicable revision; blocked user cannot retrieve ordinary listings by direct ID/search or another client |
| R05 | Task click is not fabricated social completion | Record visit separately from actual follow/join verifier; missing provider evidence cannot award completion |
| R06 | Approval precedes publication and ownership scopes all private access | Server state/revision/owner validation on mutations, lists, assets, jobs and exports; guessed owner IDs fail |
| R07 | Five referral levels share campaign-funded allocations equally | Unique graph/issuance and asset/pool provenance; no self/cycle/duplicate commission; five equal shares only under approved precise basis/rounding |
| R08 | Asset/pool identity, not token symbol, governs money | Ledger partitions by network/asset/contract/campaign; identical ALC labels never authorize cross-campaign spending |
| R09 | Partial claims preserve unpaid eligible rewards | Lock/reserve exact entitlements; two concurrent requests cannot exceed liability or settle the same entitlement twice |
| R10 | Two attempts per stable claim batch | Persist batch, snapshot and atomic count; reject third counted attempt and attempts to rename/recreate the batch; counting events require approval |
| R11 | Unknown transaction outcome is not a failed transfer | Keep reservation and reconcile; timeout/restart cannot release money into a duplicate claim |
| R12 | Settlement requires genuine final indexed evidence | Verify network, contract, recipient, asset, amount, event identity and finality; wrong asset/hash or mere submission cannot settle |
| R13 | Wallets are external, owned and network-specific | Challenge-bound proof, chain-aware normalization; no user key fields; address replacement requires OTP and cannot silently redirect pending claim |
| R14 | Gas payer and funding are truthful | Validate supported owner-funded mechanism or user consent; insufficient native gas is distinct from token solvency |
| R15 | Contract/configuration is not live execution | No contract/RPC/capability means explicit unavailable execution; no invented address, receipt, balance or finality |
| R16 | Five-minute monitoring uses real observations | Keep observed block/time/freshness; failed job does not fabricate a new balance or reset stale timestamp |
| R17 | Exhaustion disables new unfunded distribution, not history | Derived available balance accounts for liabilities/reservations; preserve unpaid entitlements/audit; resume policy must be approved |
| R18 | Timers/sorting cannot bypass eligibility | Authoritative dates; timer disappears after expiry; official placement/manual ordering never exposes unapproved/gated records |
| R19 | Public activity is real, minimized and rate-controlled | Source-event uniqueness; enabled by default, 1–3/minute, five-second popup, skip excess, latest 20; no fabricated backlog or private identity leakage |
| R20 | Email registry and messages reflect actual state | Unique identity/contact/subscription relationships; queued/accepted/delivered/bounced distinguished; consent and security exceptions enforced |
| R21 | Conversations and notifications are recipient-scoped | Recheck participants/permissions on reads, writes, subscriptions and exports; owner/user cannot see another conversation |
| R22 | Settings change behavior, not security invariants | Validated/versioned footer, social, live-activity, contract and campaign settings; no generic setting can skip permission/MFA or set a balance |
| R23 | Admin rights do not override financial evidence or wallet consent | Audit reason and effective grant checks; all-rights role cannot mark an unverified transfer successful |
| R24 | Fifteen-day cleanup excludes sensitive evidence | Separate routine events from security/recovery/financial audit classes; cleanup test proves no sensitive record deleted |
| R25 | Feedback is accurate and safe | Correlated, copyable redacted error details and real status; clipboard failure handled; no credential/stack/OTP disclosure |
| R26 | All clients use the same domain decisions | One API calculation/state machine; device changes cannot bypass official gate, attempt count, funds or authorization |
| R27 | No unauthorized release or invented parameters | Explicit input/authorization gates for contracts, networks, precision, legal terms, costs and publication; reject unconfigured execution |

## Durable partial-claim design

An entitlement identifies the beneficiary, campaign/revision, originating verified task/referral event, asset and approved quantity. A batch identifies a frozen set of eligible unpaid entitlements and its authorized wallet/network; it is not a browser-generated label that resets the attempt limit.

The server transactionally creates or returns the batch, reserves its quantities and records a unique request digest. A same-key/same-payload retry returns the prior result. Conflicting payload reuse fails. A new request key cannot duplicate reserved/paid entitlements or reset an exhausted batch.

Counted-attempt events and whether pre-broadcast wallet cancellation consumes an attempt are not yet selected. After their approval, acquire the batch lock, apply exactly that rule, check count < 2, and append at most one attempt for a unique execution request. Only one unsettled execution can cover the same entitlement amount at a time.

Requested → Awaiting Wallet → Submitted → Pending Confirmation → Pending Indexing → Confirmed is the proposed lifecycle. Rejected, Reverted, Failed and Reconciliation are distinct outcomes. A timeout is unresolved, not a definitive failure. A confirmed event settles the exact reservation once; later verified tasks may create a new disjoint batch.

Contract replay keys/partial-entitlement semantics must enforce the same rule. An incompatible supplied contract blocks real execution, rather than silently reducing the requested partial-claim feature.

## Referral and funding design

Attribution tracks up to five ancestors with unlimited direct referrals, one parent fixed at registration, and transactional cycle checks. The configured referral amount is one total per referred participant and campaign, triggered once by that participant's first positive eligible task reward. Split it into five equal shares; missing ancestors and any indivisible sub-unit remainder remain undistributed. Store the accrued liability against its source completion and do not describe it as transferred without a supplied and verified campaign contract.

Missing ancestors, insufficient funding, revoked task verification, graph correction and remainder dust have explicit decision gates. The old all-required-tasks referral trigger is not silently imposed over the new source's eligible-task trigger; exactly which task/referred-user events qualify is G-06. The official-campaign access gate remains a separate rule.

## Required adversarial scenarios

- Forge completion, amount, approval, role or `claimSuccess` from each client: deny; no reward or privilege mutation.
- Open another project's direct detail/search/export before official-gate completion: deny private/gated disclosure.
- Race a Gmail alias registration, final campaign capacity slot, referral callback, claim reservation or third attempt: at most one permitted state change.
- Replay a wallet OTP or ownership challenge, change recipient mid-claim or submit wrong-network proof: reject and preserve audit.
- Claim the same entitlement under another batch/device/wallet: no double settlement and no limit reset.
- Receive late success for an apparently timed-out first transaction: reconcile before allowing a second spend.
- Receive wrong-token/recipient/contract events or a reorg before finality: never show confirmed claim.
- Run stale/failed balance jobs or rate-limit public events: show truthful freshness and skip excess without inventing events.
- Read another user's chat/notification/export or let a revoked admin act: deny server-side.
- Execute routine cleanup: remove only eligible routine events, not sensitive financial/security/recovery evidence.

These are planned checks; none is reported as an executed revised-product test.
