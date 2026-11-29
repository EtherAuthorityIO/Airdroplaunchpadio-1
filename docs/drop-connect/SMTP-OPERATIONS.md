# Application email: Hostinger SMTP and Clerk

## Approved boundary

Keep the existing Clerk identity provider. Hostinger handles the application's pre-signup OTP,
wallet-address-change OTP and Admin application email messages. Clerk still handles its own
sign-in, password recovery, primary-email verification and provider-owned account/security flows.
The six branded OTP templates include future login/reset/email-change/security variants, but
those templates are **not** a claim that Clerk flows now use SMTP.

There is no demo authentication, OTP preview or logging fallback. Clerk's normal development
environment label is not demo authentication and must not be bypassed with production keys.

## Secure configuration

Set server-only `SMTP_HOST=smtp.hostinger.com`, `SMTP_PORT=465`, `SMTP_USER` to the approved mailbox,
and `SMTP_FROM_NAME=Airdrop Launchpad`. Add the rotated password as `SMTP_PASSWORD` in Secrets.
Do not put passwords in chat, files, templates, logs, Admin settings or client-prefixed variables.
Never disable TLS certificate validation. An Admin can edit display name/reply-to, not spoof the
authenticated mailbox. Password rotation requires restarting the API process.

## Verification and evidence

The Admin Email status checks TLS and SMTP authentication only. It does not send a message and
does not establish inbox delivery, SPF/DKIM/DMARC correctness or consent to marketing.
A provider message ID and SMTP acceptance mean **accepted for delivery**, not received/read.
No automatic transition labels a real mailbox test as received without recipient confirmation.

After credentials are supplied:

1. Run `pnpm --filter @workspace/api-server smtp:check` to check real port-465 TLS and SMTP authentication without logging transport objects.
   Add `-- --send-test` to send one actual, self-addressed non-OTP test email; confirm its reference in the mailbox.
2. Request a real registration email to an authorized test mailbox.
3. Confirm actual receipt, branding, purpose, expiry and spam-folder behavior.
4. Enter the received OTP normally; never expose it through diagnostic tools.
5. Exercise invalid/expired/replayed codes and resend, cooldown and attempt/rate limits.
6. Verify a wallet-address-change email and the atomic one-time address update.
7. Check User, Project Desk and Admin role entry without granting access by panel choice.
8. Test Clerk login, recovery and email changes separately; Hostinger success does not prove them.

Database security tests create uniquely named, short-lived test challenges and clean them up.
They are not a mock SMTP server or a runtime bypass, and cannot prove real email delivery.

## Limits and failure behavior

- Secure random six-digit codes; purpose-bound HMAC hashes with `SESSION_SECRET`; 10-minute expiry.
- Signup: one verification only, then a separate 30-minute single-use registration handoff.
- Signup requests: 60-second cooldown, 3 per mailbox per 15 minutes, IP rate cap; 5 incorrect
  attempts lock the challenge. Resending replaces the hash and invalidates the previous code.
- Wallet challenges retain their account/network/address binding, cooldown and rate/attempt limits.
- Signup request responses are deliberately generic to avoid revealing registered accounts or
  recipient-specific rejections. Delivery failures invalidate the pending challenge and log
  only a sanitized category; they never create an alternate code path.
- The SMTP worker handles one recipient per tick and stores each acceptance separately. SMTP
  does not offer Resend's batch/idempotency API; a crash after provider acceptance but before the
  database write can still make a manual retry duplicate a message.
- Respect the mailbox's actual sending limits. Bulk-mail reputation, bounce processing,
  SPF/DKIM/DMARC and inbox acceptance require separate operational verification.
