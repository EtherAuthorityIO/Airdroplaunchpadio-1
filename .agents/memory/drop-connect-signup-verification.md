---
name: Airdrop Launchpad signup verification
description: Product decision for how Airdrop Launchpad verifies new email registrations and manages passwords.
---

Airdrop Launchpad uses app-owned PostgreSQL email/password authentication with a **minimum 6-character password** and `HttpOnly` sessions, while preserving the separate app-level Hostinger SMTP email OTP before registration.

**Why:** On 2026-12-12 the user explicitly requested changing the minimum password length from 15 characters to 6 characters and chose app-owned PostgreSQL auth (over Clerk's 8-character minimum floor), while instructing that the existing email OTP system remain untouched.

**How to apply:** preserve the pre-signup Hostinger SMTP OTP flow and 6-character minimum password policy; keep `app_users.clerk_user_id` as the primary key column for compatibility with existing accounts and foreign keys. Password resets also use Hostinger SMTP 6-digit OTPs and revoke existing sessions.

The user later chose a clean app-owned email/password system and explicitly rejected Google OAuth, Clerk Managed Sign-in, and Replit Auth. Legacy Clerk accounts must recover access by setting a local password through the existing Hostinger email OTP, without changing their canonical user ID or related app data.

**Why:** On 2026-12-13 the user explicitly reversed the earlier choice to retain Clerk sign-in and directed that existing accounts keep their permanent IDs and data while moving to email/password sign-in.

**How to apply:** offer no social sign-in or Clerk browser session. Keep existing `app_users.clerk_user_id` values and linked records unchanged. A legacy identity with no app row can be recovered only after matching one verified Clerk email and completing the existing Hostinger six-digit reset OTP; never merge ambiguous identities or create a second account for an existing normalized email.

Remove all temporary OTP display, code logging and verification fallbacks, including in development.

**Why:** the user replaced the earlier temporary-testing request with real email-only verification.

**How to apply:** missing or failed email delivery must not create a preview code, log a code, or authorize account/wallet changes.

Application-owned email verification must allow at least 10 code requests and 10 code-entry attempts rather than the earlier smaller limits.

**Why:** The user requested a minimum of 10 requests/attempts throughout the application's OTP flows after encountering the earlier limit.

**How to apply:** Apply the limit consistently to registration and wallet-change OTPs, including mobile clients calling the shared backend.
