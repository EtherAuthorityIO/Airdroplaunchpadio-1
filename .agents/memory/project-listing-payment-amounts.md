---
name: Project listing payment amounts
description: Pricing and verification policy for Project Desk listing fees.
---

Admin configures each plan's USD price and the exact token amount for every accepted payment method. Do not derive token amounts from an unapproved exchange-rate feed or invent plan prices, benefits, or receiving wallets.

**Why:** The user chose fixed Admin-configured amounts instead of a live rate feed so the payable amount stays explicit and verifiable.

**How to apply:** Keep all six plans blank and inactive until configured. Verify supported EVM payments against the submitted network, recipient, token, amount, and successful receipt. For networks without a live adapter, require an Admin decision with a saved audit reason. Snapshot payment terms so later plan or method edits do not rewrite receipt history.
