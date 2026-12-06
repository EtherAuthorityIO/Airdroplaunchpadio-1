---
name: Airdrop Launchpad signup verification
description: Product decision for how Airdrop Launchpad verifies new email registrations.
---

Airdrop Launchpad keeps Clerk for sign-in and requires a separate app-level email OTP before a new Clerk registration. Clerk's own email verification link still follows signup; this OTP is not an email-OTP login factor.

**Why:** the user selected "Add OTP before Clerk signup" after learning Clerk's managed flow does not provide email OTP sign-in or registration.

**How to apply:** preserve this pre-signup OTP flow when changing registration. Do not silently move it to every login or replace Clerk; ask before changing the identity provider or verification policy.

Use Hostinger SMTP for application-controlled email (including the pre-signup and wallet-change OTPs), but keep Clerk-owned sign-in, recovery and email verification on Clerk's managed delivery.

**Why:** the user selected “Preserve Clerk; use partial SMTP” after being told that Replit-managed Clerk authentication mail cannot be redirected to Hostinger through application code.

**How to apply:** do not claim that adding SMTP changes Clerk delivery or introduces an OTP login factor. Any identity-provider migration needs separate approval.

Remove all temporary OTP display, code logging and verification fallbacks, including in development.

**Why:** the user replaced the earlier temporary-testing request with real email-only verification.

**How to apply:** missing or failed email delivery must not create a preview code, log a code, or authorize account/wallet changes.

Application-owned email verification must allow at least 10 code requests and 10 code-entry attempts rather than the earlier smaller limits.

**Why:** The user requested a minimum of 10 requests/attempts throughout the application's OTP flows after encountering the earlier limit.

**How to apply:** Apply the limit consistently to registration and wallet-change OTPs, including mobile clients calling the shared backend. Clerk-owned sign-in and recovery limits are managed separately; do not claim application code changes those provider limits.
