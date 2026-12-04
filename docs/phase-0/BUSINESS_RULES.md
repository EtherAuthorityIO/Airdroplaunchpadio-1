# Business Rules

> Historical rules. The [Airdrop Launchpad rules](../drop-connect/RULES.md) supersede conflicting funding, referral-trigger and claim interpretations here. Do not enforce the old platform-only treasury model against revised campaign-funded referrals.

**Status:** Confirmed rules extracted from source; technical enforcement below is proposed, not implemented.

## Invariants and enforcement

| Rule | Invariant | Proposed enforcement and negative check |
|---|---|---|
| R-01 | Registration does not require a wallet. | Identity registration schema contains no required wallet field; register without connecting one. |
| R-02 | Only backend-verified task records count as completion. | Client cannot write verification status or amounts; forged completion payload is rejected. |
| R-03 | Referral qualification requires every Required Task of the applicable campaign to be verified. | Evaluate the approved campaign/task revision and authoritative verifications transactionally; one missing/rejected/pending Required Task prevents qualification. |
| R-04 | Optional Tasks cannot block referral qualification. | Evaluate required subset only; uncompleted Optional Task leaves qualification unchanged but its own configured reward remains separately evaluable. |
| R-05 | Referral rewards are ALT-funded only. | Allocation carries an immutable funding domain; reject any referral posting against a project pool. |
| R-06 | ALT and project rewards are separately accounted. | Separate pool ownership/provenance and ledger partitions; reports do not add different assets as if fungible. |
| R-07 | No invented financial terms. | Missing approved formula/rates/token decimals/contract/funding terms blocks affected configuration or execution with a clear reason. Never use a default rate. |
| R-08 | Balances derive from an authoritative immutable ledger. | No mutable balance setter; transactional postings, unique source keys, and reconciliation. Correct with linked reversal/adjustment, not deletion. |
| R-09 | Task retries, callbacks, reward generation and claims are idempotent. | Scoped unique keys plus payload digests and locked transactions; repeated same operation returns its prior outcome and conflicting reuse is rejected. |
| R-10 | Campaigns require approval before publication. | Server state machine checks owner/project/account status and revision approval. Owner attempts to publish an unapproved campaign fail. |
| R-11 | Owners see only their own private data. | Derive owner scope from session and relational ownership on reads/writes/counts/exports/assets/jobs; never trust a supplied owner ID. |
| R-12 | Self/circular referral relationships are prohibited. | Reject self-parenting and cycles, serialize concurrent graph changes, detect suspicious duplicates without assuming one signal proves fraud. |
| R-13 | Attribution is immutable after qualification except an approved correction process. | Reject routine edits after qualification; corrections require future policy, authorization and durable audit. |
| R-14 | Successful claim requires genuine final evidence. | Verify chain, contract/program, execution success, expected event, recipient, asset and amount, finality and indexed uniqueness before settlement. A supplied hash is only a lookup hint. |
| R-15 | A partial claim cannot consume the remaining allocation. | Reserve only requested approved amount; lock allocation for concurrent requests; settle/release based on verified outcome. Contract must support partial claims. |
| R-16 | Never request/store user seed phrases or private keys. | Wallet-owned signatures/transactions only; no key-entry forms, logs, telemetry or database fields. |
| R-17 | Missing verification integrations are not success. | Expose unavailable state; an explicitly configured manual evidence workflow may be used, never an undisclosed fallback. |
| R-18 | Email delivery claims require real delivery evidence. | Missing provider configuration blocks sending; distinguish queued, provider-accepted, delivered if observable, bounced and failed. |
| R-19 | Sensitive admin and financial operations are permissioned and audited. | Deny by default; require role/permission and MFA checks where required; append actor/target/reason/correlation and redacted change evidence. |
| R-20 | Legal documents are versioned and approval is not implied. | Accept immutable version IDs, not just checkbox state; retain acceptance evidence subject to approved privacy/retention policy. |
| R-21 | No production, real funds/contracts or paid services without authorization. | Separate environment credentials and explicit approval gates; test fixtures/testnets clearly labeled and not presented as live results. |
| R-22 | Client-supplied balances/eligibility/verification/claim-success are never authoritative. | Reject prohibited input fields rather than silently trusting them; compute response from owned records and verified external evidence. |

## Qualification algorithm — deliberately incomplete where policy is missing

1. Load the participant, campaign, immutable applicable task revision, and referral relationship.
2. Enforce participant/account/campaign eligibility under approved policy.
3. Collect active Required Tasks from the applicable revision.
4. If that set is empty, do not invent a vacuous qualification rule: return `POLICY_UNCONFIGURED` until D-10 is resolved.
5. Qualify only when every task has a valid verified record for that participant and revision.
6. Persist qualification uniquely for the referred participant and campaign/revision scope.
7. Separately evaluate an approved commission policy, qualifying referrer, funding and caps.
8. Post a commission at most once against the ALT funding domain in a transaction.

Qualification is not a payment and does not promise funds. Missing rates or insufficient funds cannot produce a fabricated reward. The approved funding-shortfall policy will determine whether issuance waits, fails or is queued; no behavior is selected here.

## Proposed task transition model

- Not Started → In Progress or Submitted (depending on task/verifier).
- In Progress → Submitted, Failed or Expired.
- Submitted → Pending Verification; backend-only verification may move directly to Verified after real validation.
- Pending Verification → Verified, Rejected, Failed or Expired.
- Rejected/Failed → In Progress or Submitted only when approved retry/window rules permit.
- Verified is not client-resettable. Revocation and downstream qualification/reward treatment require the policy in D-10.
- Expired cannot be reopened by an ordinary participant.

Every transition appends history with method, actor/service, time, reason and evidence reference. Interactive daily reset timezone, attempt limits and tap semantics must be decided before those task types activate.

## Proposed campaign transition model

Draft → Submitted → Under Review → Approved → Scheduled or Published → Active → Completed or Expired.

- Rejection records reason and an authorized resubmission path; previous decisions are preserved.
- Administrative suspension/cancellation records who/why and the previous state.
- Scheduler activation checks approval, start/end window, limits, funding prerequisites and relevant account status.
- Reopening, suspension resume, post-approval changes and existing-participant/reward treatment require D-09; do not assume balances are erased.

## Proposed claim model

Requested → Awaiting Wallet → Submitted → Pending Confirmation → Pending Indexing → Confirmed.

Failures may be Rejected, Reverted, Failed, or require reconciliation; timeouts are **unknown/pending**, not proof of failure. An uncertain transaction must not release a reservation and permit double spending. Restarted workers resume from durable checkpoints. EVM reorgs and Solana finality exceptions enter reconciliation rather than silently rewriting immutable history.

Claim status and reward status are related but not interchangeable. A transaction record can exist without a successful claim. Only the confirmed evidence transaction posts settlement.

## Mandatory business-rule test examples

| Given / When | Expected |
|---|---|
| All Required Tasks verified; Optional Task pending | Referral can qualify; amount still requires approved policy/funding |
| One Required Task pending; browser sends `verified=true` | No qualification; unauthorized status write rejected |
| Replayed provider callback or duplicate worker execution | One verification outcome and at most one issuance |
| Two simultaneous joins for the final campaign slot | At most one new participant admitted |
| Two simultaneous claims against the same remainder | Total reservation/settlement never exceeds allocation |
| Referral requested from project funds | Rejected; no ledger mutation |
| Valid transaction hash but wrong recipient/token/contract/network/amount | No successful claim or settlement |
| Transaction submitted but not final/indexed | Claim remains pending |
| Missing social credentials or email provider | Explicit unavailable/blocked result, not success |
| Owner guesses another owner's ID or export URL | Access denied without private-data disclosure |
| Admin adjusts allocation | Permission/MFA policy enforced; append audited adjustment, never overwrite ledger |

These are test specifications. They have not been executed against an application.
