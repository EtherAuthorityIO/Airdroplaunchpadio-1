---
name: Airdrop Launchpad signup verification
description: Product decision for how Airdrop Launchpad verifies new email registrations and manages passwords.
---

Airdrop Launchpad uses app-owned PostgreSQL email/password authentication with a **minimum 6-character password** and `HttpOnly` sessions, while preserving the separate app-level Hostinger SMTP email OTP before registration.

**Why:** On 2026-12-12 the user explicitly requested changing the minimum password length from 15 characters to 6 characters and chose app-owned PostgreSQL auth (over Clerk's 8-character minimum floor), while instructing that the existing email OTP system remain untouched.

**How to apply:** preserve the pre-signup Hostinger SMTP OTP flow and 6-character minimum password policy; keep `app_users.clerk_user_id` as the primary key column for compatibility with existing accounts and foreign keys. Password resets also use Hostinger SMTP 6-digit OTPs and revoke existing sessions.

The user chose to keep Clerk sign-in for existing accounts alongside app-owned PostgreSQL password auth for new sign-ups. Existing Clerk identities and passwords do not automatically transfer into PostgreSQL; the production `app_users` table may be empty even while Clerk has existing accounts.

**Why:** the user confirmed a recent production restore point and chose to preserve existing Clerk sign-in after the production database read found zero `app_users`.

**How to apply:** keep Clerk sign-in available for existing accounts, send new registrations through the unchanged Hostinger OTP and 6-character PostgreSQL password flow, and point the Clerk sign-up link to the app's OTP route rather than Clerk registration. Clerk users without an `app_users` record must still complete the existing app OTP/onboarding gate before their app account is provisioned; do not claim their old Clerk password works in local password login.

When a verified Google/Clerk identity uses an email already attached to a verified app account, link that identity to the existing canonical app user instead of creating or replacing the account.

**Why:** On 2026-12-12 the user required Google sign-in to avoid duplicate accounts and preserve existing User IDs, referral IDs, sponsor links, Telegram details, wallets, and reward history.

**How to apply:** store new identity aliases separately, keep `app_users.clerk_user_id` and all existing foreign-key relationships unchanged, require a verified exact normalized email match, and continue requiring the existing Hostinger OTP before creating a brand-new app account.

Remove all temporary OTP display, code logging and verification fallbacks, including in development.

**Why:** the user replaced the earlier temporary-testing request with real email-only verification.

**How to apply:** missing or failed email delivery must not create a preview code, log a code, or authorize account/wallet changes.

Application-owned email verification must allow at least 10 code requests and 10 code-entry attempts rather than the earlier smaller limits.

**Why:** The user requested a minimum of 10 requests/attempts throughout the application's OTP flows after encountering the earlier limit.

**How to apply:** Apply the limit consistently to registration and wallet-change OTPs, including mobile clients calling the shared backend.
