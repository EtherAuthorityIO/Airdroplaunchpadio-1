---
name: Official campaign visibility
description: Product rule for separating the platform-owned campaign from project-owner campaigns.
---

The official Airdrop Launchpad campaign is a distinct platform-owned listing and must appear before project-owner campaigns on both the public homepage and signed-in User Dashboard. Keep owner campaigns in their separate lifecycle groups. Public pages may show public campaign configuration, but user-specific task progress and claim eligibility must come from authenticated server responses and remain private.

**Why:** The user specified this separation to keep the platform campaign prominent without mixing it with owner listings or implying unverified progress and rewards.

**How to apply:** Reuse the official campaign record and existing APIs. Do not duplicate the campaign, endpoint, or data; do not calculate user progress or claim eligibility from client-side clicks or displayed task totals.
