---
name: Project lifecycle categories
description: Airdrop Launchpad's approved project status and ordering rules.
---

For an approved, non-archived project, an Admin's manual status override takes precedence. Otherwise, enabled campaign dates determine whether the project is Running or Upcoming; paused or disabled campaigns do not make it look active. A project is Completed when all scheduled campaigns have ended, and Inactive when no active campaign applies. Admin rank is manual within each status category.

Public discovery has five ordered sections: E-Voting Airdrops, Upcoming, Running, Inactive, and Completed. E-Voting is a live-only overlay, not a fifth lifecycle status. Show it only when backend checks confirm the approved ballot is enabled, within its voting window, not closed or finalized, and its configured funded reward pool and Testnet readiness are verified. Do not duplicate that project in a lifecycle section while its ballot is open. Once voting closes or finalizes, show the project in its underlying lifecycle category. If on-chain state cannot be verified, do not present the ballot as open.

**Why:** the user specified these lifecycle and ordering rules for the unified project-management flow.

**How to apply:** keep project approval as the public access gate, calculate lifecycle separately from approval, and preserve manual rank within each category. Apply the same five-section discovery order on web and mobile; keep the Admin and Owner status controls limited to the four lifecycle states.
