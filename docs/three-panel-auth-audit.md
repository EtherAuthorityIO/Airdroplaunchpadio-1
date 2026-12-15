# Three-Panel Authentication Audit

**Date:** 2026-12-15  
**Environment:** Replit development preview  
**Scope:** User Panel, Project Desk (Project Owner Panel), and Admin Panel sign-in routing and authorization gates. No production endpoints or production data were used. Public copy, account records, roles, and existing content were not edited. No account, password-reset, or OTP form was submitted.

## Executive summary

- Anonymous visitors are redirected to a sign-in route that preserves the requested panel for User, Project Desk, and Admin.
- The shared `/login` entry now offers all three panel choices; existing panel-specific links still go directly to the requested sign-in form.
- The sign-in form, Google button, password-reset link, and sign-up link render for each panel route.
- Anonymous API requests were denied for all three panels. The role matrix tests pass for users, project owners, admins, super admins, and suspended accounts.
- Found and fixed a client-side guard-state issue: switching panel routes could reuse an earlier panel's successful access state without rechecking the new panel. The guard now remounts when the panel changes.
- The supplied production screenshots showed Google sign-in stuck on its callback spinner. A read-only production telemetry investigation found the Clerk OAuth callback completed but no app identity-exchange request followed. The callback now resumes from an already-finalized Clerk session and shows a panel-specific recovery link instead of spinning indefinitely.
- Credential-based sign-in, Google OAuth completion, OTP delivery, and password reset could not be tested without approved test identities and mailboxes. No synthetic accounts or role changes were created.

## Results

| Area | Status | Evidence |
|---|---|---|
| User Panel entry | **PASS** | Visiting `/panel/user` without a session redirected to `/sign-in?panel=user`. The email/password fields, Google button, forgot-password link, and create-account link rendered. |
| Project Desk entry | **PASS** | Visiting `/panel/project_desk` without a session redirected to `/sign-in?panel=project_desk`. The same sign-in controls rendered, and reset/sign-up links retained `panel=project_desk`. |
| Admin Panel entry | **PASS** | Visiting `/panel/admin` without a session redirected to `/sign-in?panel=admin`. The same sign-in controls rendered, and reset/sign-up links retained `panel=admin`. |
| Anonymous API authorization | **PASS** | `GET /api/auth/session` returned `200` with `authenticated: false`. `POST /api/auth/panel-access` returned `401 AUTHENTICATION_REQUIRED` for each of `user`, `project_desk`, and `admin`. |
| Role authorization | **PASS** | Five isolated logic tests passed: regular users only enter User; project owners enter User and Project Desk but not Admin; admins enter Admin and need an explicit grant for Project Desk; super admins enter all three; suspended accounts enter none. |
| Panel switching | **FAIL → PASS** | The guard stored a successful check across route-parameter changes. A User-to-Admin or Project Desk-to-Admin SPA navigation could therefore reuse stale client authorization. The route now remounts its guard for each panel. A regression test confirms state resets across User → Project Desk → Admin. |
| Shared `/login` chooser | **PASS** | `/login` displays User Panel, Project Desk, and Admin Panel links. Each card targets its matching `panel` sign-in route. At 390×844, all three cards were visible and usable without horizontal overflow. |
| Google callback recovery | **FAIL → PASS in Dev** | The production telemetry investigation reported Clerk's OAuth callback returning `303`, but no subsequent `/api/auth/google/exchange` request during the screenshot window. The Dev callback now continues to app completion when Clerk is already signed in, and after 15 seconds shows a recovery link retaining the selected panel. Tests cover all three panel targets; a Dev browser check confirmed the Admin recovery path. |
| Password sign-in with an existing account | **BLOCKED** | No approved test identity/password was available. I did not use or request real account credentials, create users, or change roles. |
| Google identity exchange after callback | **NOT TESTED** | The repair's client handoff was tested with a simulated finalized Clerk session, but no real Google account sign-in was completed and the repaired code was not published. |
| Signup OTP and password reset delivery | **NOT TESTED** | The relevant forms/routes were not submitted, so SMTP delivery and account changes were not exercised. |
| Protected panel contents after sign-in | **NOT TESTED** | The public preview browser has no signed-in test account. This audit verified panel entry and server authorization gates, not the contents or workflows inside authenticated panels. |
| Browser console | **PASS** | The sign-in page rendered at 390×844 with no browser runtime error. The Clerk development-key warning appeared; this is expected in preview and was not changed. |

## Corrections

1. Added a shared `/login` chooser for User Panel, Project Desk, and Admin Panel. Existing explicit panel links continue directly to their matching sign-in form.
2. Added a panel-scoped React remount boundary around both the post-sign-in continuation guard and direct panel routes. A change from one panel to another now discards the previous panel's `allowed`, `failure`, and `started` state before checking access again.
3. Added a Clerk-session fallback for a callback that does not hand off, plus a 15-second failure state with a return link for the selected panel.
4. Added regression tests for the three chooser destinations, guard reset across all three panels, callback fallback for all three panel targets, and timeout recovery.

No public content, account data, roles, or business rules were changed. Browser visits may have generated normal development-only analytics events; no production data was touched.

## Verification

- Frontend TypeScript typecheck: **passed**.
- Frontend tests: **60 files, 292 tests passed**.
- Panel-role authorization tests: **5 passed**.
- Development browser checks: all three anonymous panel routes reached their panel-specific sign-in form; panel context remained on reset and signup links.
- Development callback recovery check: a callback with no active OAuth state stopped spinning after 15 seconds and showed a recovery link to `/sign-in?panel=admin`.
- Frontend build: **passed**. Existing Vite source-map and large-chunk warnings remain non-fatal.
- Deployment or publication: **none**.

## Published incident evidence

A read-only production telemetry investigation for 2026-12-14 18:10–18:45 UTC reported successful Clerk session creation and a `303` from Clerk's OAuth callback, followed by no logged app Google identity-exchange request. It found no error-severity log tied to the callback and could not prove why the browser stayed on the spinner. This is production telemetry evidence, not a completed post-fix production test.
