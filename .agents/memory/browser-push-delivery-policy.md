---
name: Browser push delivery policy
description: Honest Web Push outcomes, uncertain submission retries, signing-key continuity and SDK compatibility.
---

Treat provider acceptance and browser display requests as separate facts, neither
as proof the OS showed a notification. Do not automatically retry a submission
whose HTTP outcome is unknown; preserve uncertainty instead.

**Why:** standard Web Push does not provide universal confirmed-delivery receipts
or an exactly-once submission primitive. Retrying an interrupted request can
produce duplicate messages even when the original provider response was lost.

**How to apply:** retain distinct accepted, failed, unknown and browser-reported
outcomes. Preserve database/device duplicate guards when changing scheduling or
adding retry controls. Do not turn missing receipts into fabricated delivery.

## Signing-secret continuity

Do not silently regenerate push signing keys after a decryption failure. Migrate
encrypted credentials deliberately when rotating the server encryption secret.

**Why:** existing browser subscriptions are bound to the original signing key;
generating replacements can strand every subscribed device. Encrypted private
keys and subscription capabilities must remain recoverable across restarts.

**How to apply:** restore the original encryption secret or conduct a controlled
migration and re-subscription plan, rather than treating decryption errors as
first-run setup.

## SDK compatibility

Use named/namespace imports for the ESM Web Push library, and verify the actual
runtime API rather than relying only on its external type declarations.

**Why:** the library's version 4 removed its default export while the separately
published types still allowed a default import. Type checking and runtime module
loading therefore disagreed.

**How to apply:** include an offline signing/encryption smoke check when updating
the dependency; never test by broadcasting to real subscribers.
