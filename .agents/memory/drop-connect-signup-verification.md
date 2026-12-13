---
name: Airdrop Launchpad signup verification
description: Product decision for how Airdrop Launchpad verifies new email registrations and manages passwords.
---

Airdrop Launchpad uses app-owned PostgreSQL email/password authentication with a **minimum 6-character password** and `HttpOnly` sessions, while preserving the separate app-level Hostinger SMTP email OTP before registration.

**Why:** On 2026-12-12 the user explicitly requested changing the minimum password length from 15 characters to 6 characters and chose app-owned PostgreSQL auth (over Clerk's 8-character minimum floor), while instructing that the existing email OTP system remain untouched.

**How to apply:** preserve the pre-signup Hostinger SMTP OTP flow and 6-character minimum password policy; keep `app_users.clerk_user_id` as the primary key column for compatibility with existing accounts and foreign keys. Password resets also use Hostinger SMTP 6-digit OTPs and revoke existing sessions.

The user later requested email-only authentication, then explicitly reversed that decision and chose Google sign-in alongside app-owned email/password. Google OAuth is an identity bridge only; Clerk Managed Sign-in and Replit Auth remain disallowed.

**Why:** On 2026-12-13 the user selected restoring Google sign-in after the email-only implementation removed the option, while continuing to require preservation of existing accounts and the 6-character local password policy.

**How to apply:** keep `app_users.clerk_user_id` as the canonical app user ID and preserve every linked record. Link a verified Google identity to an existing account only by an exact normalized-email match; never reassign an identity already mapped elsewhere or create a second account for the same normalized email. Use app-owned sessions for authorization. Keep legacy Clerk password recovery behind the existing Hostinger six-digit OTP and do not expose Clerk's managed password UI.

Remove all temporary OTP display, code logging and verification fallbacks, including in development.

**Why:** the user replaced the earlier temporary-testing request with real email OTP verification.

**How to apply:** missing or failed email delivery must not create a preview code, log a code, or authorize account/wallet changes.

Application-owned email verification must allow at least 10 code requests and 10 code-entry attempts rather than the earlier smaller limits.

**Why:** The user requested a minimum of 10 requests/attempts throughout the application's OTP flows after encountering the earlier limit.

**How to apply:** Apply the limit consistently to registration and wallet-change OTPs, including mobile clients calling the shared backend.
