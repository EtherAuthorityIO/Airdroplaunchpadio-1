---
name: E-Voting implementation and release gates
description: Current development scope and safety gates for the Community E-Voting workflow.
---

The latest request supersedes the earlier E-Voting retirement decision for development: compare and implement the uploaded Community E-Voting specification. Use simple majority, a fixed 72-hour period, owner-set reward amount per vote, and stop accepting votes when the allocation cap is reached. Keep reward configuration separate from ordinary task rewards and preserve all existing records.

Do not publish, deploy contracts, alter production data, or move funds without separate explicit authorization. A saved allocation is not funded and a configured contract is not proof of payout capability. Keep voting activation blocked until token funding, per-vote reward transfer, project-specific gas requirements, and actual testnet behavior are implemented and verified.

**Why:** the user later directed development against the uploaded E-Voting specification and selected owner-set per-vote rewards with automatic closure at the allocation cap, while preserving the separate no-production/no-funds gate.

**How to apply:** use the development database only; keep E-Voting read-only until real funding and payout checks exist; never claim testnet, Telegram, or blockchain behavior without live evidence.
