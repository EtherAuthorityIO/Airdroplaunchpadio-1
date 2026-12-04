---
name: Community activity integrity
description: Rules for trustworthy public and dashboard activity notifications.
---

Community activity notifications must come from real server-recorded platform events. Never seed or synthesize people, countries, claims, deposits, rewards, or withdrawals for display. Only publish claim or withdrawal activity after the underlying transaction is verified; only publish deposit activity from a verified funding source.

**Why:** Airdrop Launchpad requires community activity to reflect actual platform behavior, and a claim must not be presented as successful without blockchain verification.

**How to apply:** When adding an activity event, emit it in the same backend flow that records or verifies the underlying action. If no verified workflow exists, omit that event type rather than showing a placeholder.
