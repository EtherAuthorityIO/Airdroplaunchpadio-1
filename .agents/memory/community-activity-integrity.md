---
name: Community activity integrity
description: Rules for trustworthy public and dashboard activity notifications.
---

Real community activity notifications must come from server-recorded platform events. Only publish claim or withdrawal activity after the underlying transaction is verified; only publish deposit activity from a verified funding source.

The user subsequently authorized a display-only fallback during quiet periods: prefer actual historical events, labelled **Historical activity · not live**, then clearly labelled **Demo example · not real activity** copy when history is insufficient. Never insert fallback examples into activity, user, transaction or analytics tables; never invent countries or timestamps for examples, or simulate financial success. Fresh real activity must suppress fallback.

**Why:** The user explicitly requested an active-looking idle popup experience without fake visitors, registrations, analytics, or claims, while keeping real activity the highest priority.

**How to apply:** Record real events in their actual backend workflows. Keep fallback provenance separate from live events in the API and render its label visibly. Do not send display-only fallback through consumers that cannot show those labels. Bot requests, private previews and privacy opt-outs must not generate public page-visit activity.
