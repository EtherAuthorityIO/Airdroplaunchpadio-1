---
name: Partial claim attempt policy
description: Claim batching and wallet-specific attempt limits for campaign rewards.
---

Users may claim completed, unpaid task rewards in partial batches. Allow at most two claim attempts per campaign and wallet; unsuccessful or cancelled transaction attempts still count, while only blockchain-verified task rewards become claimed.

**Why:** The user confirmed “partial claims, two attempts each.” A task reward must not be consumed before a verified transaction, or failed attempts could permanently remove eligibility.

**How to apply:** Key attempt limits by campaign, network, and network-normalized wallet identity. Keep failed attempt records for the cap, release their reserved task items, and mark items claimed only after chain verification.
