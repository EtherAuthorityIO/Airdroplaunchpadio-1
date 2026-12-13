# Approved identity and Super Admin recovery decision

> Subsequent presentation revision: the user approved exactly three panels, with Super Admin as a protected role inside Admin. The four-panel presentation in the original decision below is historical and superseded. The user later changed the provider and password-length choices; the other approved security/bootstrap/recovery parameters remain unchanged. See the [current architecture](../drop-connect/ARCHITECTURE.md) and [decision precedence](../drop-connect/DECISIONS.md). Current product brand: Airdrop Launchpad (airdroplaunchpad.com).
>
> Current authorization update (2026-12-04): The user accepted the revised baseline and separately authorized Phase 2 identity/authentication work. This supersedes the historical “no Phase 2 implementation authorized” boundary below for Phase 2 only; it does not mean the approved security controls are implemented or verified.
>
> Current authentication update (2026-12-13): The user chose Google sign-in alongside app-owned email/password. Clerk is only the Google OAuth identity provider; do not use Clerk Managed Sign-in or Replit Auth. The local password minimum is six characters. Email OTP remains on Hostinger SMTP.

**Approval:** product owner, 2026-11-27, explicit “Approve this design” answer.
**Scope:** D-03 provider selection, D-04 stated security parameters, and the identity/bootstrap/recovery portion of D-16. Decision only; no provisioning or Phase 2 implementation authorized.

## 1. Provider and prerequisites

The original provider selection below is historical and superseded. Current authentication uses app-owned PostgreSQL email/password accounts (six-character minimum) and app-owned sessions. Clerk provides Google OAuth identity verification only; it must not render managed password flows or determine application authorization. Replit Auth remains disallowed. Verified email matching may link a Google identity to a canonical local account but must never grant privileges from email alone.

Read-only discovery on 2026-11-27 reported Clerk **not configured** and dashboard access **unavailable** for the current user/app. This is not proof of eligibility, configuration access or a usable subscription. Before implementation:

1. Resolve and verify authorized access to the required managed Clerk settings.
2. Confirm the managed offering supports the approved password policy, email verification/reset, authenticator MFA/backup codes, session controls and server-side strict MFA checks in the selected SDK.
3. Confirm applicable production MFA entitlement and any cost. Clerk's public documentation lists production MFA as paid; do not assume public Clerk pricing and Replit-managed entitlements are identical. Separate spending approval is mandatory.
4. Resolve D-05 authentication email delivery, code expiry/attempt/resend behavior and compatibility with the shared sender decision. Do not silently substitute Clerk-only email for the shared configurable email requirement.
5. Obtain separate Phase 2 implementation authorization. Failure of any required capability returns to the product owner for a provider/design decision; no security downgrade or silent provider switch.

Development and production identities/configuration are isolated. Staging must also use an explicitly isolated, approved identity environment. A development role grant does not establish a production account or role. No instance, identity, secret or grant was created in this decision task.

## 2. Four-panel account and access policy

- One identity system serves Super Admin, Admin, Project Owner and User, with distinct permission-protected panels.
- Users register with email/password and verify email by OTP; no wallet is required at registration.
- Project Owners additionally need owner approval before restricted owner operations. This decision does not approve a multi-member organization model; D-20 remains open.
- Admin accounts are invitation-only. Public registration never confers administrative access.
- Super Admin has all application permissions and manages subordinate admins and admin/user permissions, without bypassing audit, financial rules or wallet authorization.
- Each administrative page/API enforces authorization server-side. Admin/Super Admin links remain absent from the public front page; the public footer retains Project Listing, meaning the Project Owner panel.
- Each applicable panel needs genuine sign-in, forgot-password and account flows when implementation is authorized. Hiding links is not access control.

## 3. Password, MFA, session and abuse parameters

| Area | Approved policy |
|---|---|
| Password | The earlier 15-character minimum is superseded by the user's later explicit six-character minimum. Airdrop Launchpad stores app-owned password hashes; Clerk Managed Sign-in is not used. The separate approved targets to reject compromised passwords, permit password managers and paste, and avoid arbitrary composition rules or scheduled changes remain security goals, not claims of implementation. Do not reuse the previously supplied passcode. |
| Administrative MFA | Authenticator app and single-use backup codes mandatory for Super Admin/Admin; optional for Owners/Users. Email OTP is not an administrative second factor. |
| MFA enforcement | Backend must reject missing MFA, including a provider utility's downgrade to first-factor-only verification. Sensitive administrative/security actions require MFA verified within five minutes. |
| Session lifetime | Maximum 24 hours, 30-minute inactivity expiry. Administrative access additionally limited to eight hours and 15 minutes idle. Enforce stricter role limits in application state where provider-wide settings cannot express them. |
| Revocation | Logout, suspension and privilege revocation invalidate affected access. Privileged requests check current account/grant/revocation state server-side rather than trusting an old token alone. |
| Abuse limits | Provider protections plus shared server-enforced limits: five failed login/reset-code attempts per account and 20 per IP per 15 minutes; then 15-minute cooldown. No permanent automatic lockout. |
| Email code controls | Exact authentication-code expiry/resend behavior and real delivery remain subject to the separate D-05 email decision and provider constraints. Do not claim provider-controlled limits are freely configurable. |

Implementers must check numeric boundaries, concurrency, distributed enforcement, legitimate shared-IP behavior and factor freshness. Configuration capability and effective API enforcement must be demonstrated, not inferred from a sign-in UI. This document selects parameters; it does not claim they are configured or tested.

## 4. Verified first Super Admin bootstrap

1. The intended owner registers normally in the target environment, verifies email and completes MFA enrollment.
2. An explicitly authorized operator checks that intended account against privately supplied owner configuration, confirms verified email and completed MFA, and records an explicit one-time authorization.
3. Perform an audited grant bound to the provider's immutable subject and target environment. Make the operation transactional/idempotent and consume the bootstrap authorization so reruns cannot restore a revoked grant.
4. No first-registrant privilege, automatic email-match promotion, shared/default password or provider-side creation that substitutes “marked verified” for actual ownership proof.

Account identifiers, passcodes, bootstrap authorization material and recovery secrets must not enter source, documentation, fixtures or logs. Supply identifying configuration privately through authorized configuration channels during separately approved setup. Repeat verified commissioning independently in each environment.

## 5. Recovery and emergency access

### Normal recovery

- Save single-use backup codes offline.
- Forgot-password uses provider email verification without removing MFA.
- Password reset revokes existing sessions; recovered administrators must complete MFA before regaining panel access.
- Subordinate admins cannot recover or promote themselves to Super Admin.

### Loss of every second factor and backup code

Emergency recovery requires **both** authenticated control of the hosting/provider administration account and a separate offline recovery secret established during authorized setup. Store only its verifier securely, never the raw secret in source. Possession of an email address, support message, application admin role or repository copy alone is not sufficient.

The controlled operator procedure verifies both proofs, records the security audit event, revokes sessions, resets factors and requires fresh MFA enrollment before restoring administrative access. The application must remain administratively blocked during factor reset/re-enrollment; do not create a password-only access interval. Recovery material is consumed/rotated so it cannot repeatedly bypass MFA. Ordinary subordinate administration does not expose this operation.

If both proofs cannot be established, access remains blocked pending the provider's ownership-recovery process. No guaranteed restoration, email-only override, hardcoded emergency account or master passcode is approved.

Clerk documents that resetting MFA alone does **not** revoke sessions or change a password. Explicit revocation is therefore part of this procedure, not an assumed provider side effect. Keep the provider/hosting administration account and offline recovery material accessible independently of the application being recovered.

Recovery evidence is sensitive security audit evidence, not routine admin activity subject to the 15-day cleanup. Its final retention remains under D-14/D-15; no retention period is invented here.

## 6. Portability, outage and validation boundaries

Application authorization and provider-subject mapping stay in application domain records. Clerk documents user export through its backend API; password digests and TOTP secrets require dashboard export, while backup codes are not exported. Do not promise seamless credential/MFA migration or create sensitive exports during this decision task. Authorized export/deletion procedures must respect D-14 retention/legal policy and verified tenant capabilities.

Authentication/provider errors must be explicit; never fabricate verification, bypass MFA or grant access when required identity/revocation evidence cannot be checked. Actual provider outage/session-revocation behavior must be confirmed during authorized implementation.

Acceptance of Phase 2 will require real verification/reset delivery, password-policy and attempt-limit checks, expired/replayed-code rejection, first-admin ownership/MFA proof, missing/stale-factor denial, wrong-role/suspended-user denial, revocation, role isolation, bootstrap rerun safety and recovery rehearsal. No such flow was built or tested here.

## 7. Decision history and remaining boundaries

- Product owner accepted Phase 1 and authorized decision work through **“Accept and continue decisions”**, 2026-11-27.
- Product owner approved the complete proposal above through **“Approve this design”**, 2026-11-27.
- D-03: provider/design selected, with explicit pre-implementation capability/access/cost/email prerequisites.
- D-04: listed password/MFA/session/abuse parameters approved; authentication delivery/code settings remain with D-05.
- D-16: bootstrap, core panel identity boundaries and recovery approved; detailed subordinate permission matrix, financial authorities, dual-control thresholds and auditor visibility remain open.
- No prior provider decision was superseded; the historical four-character minimum is explicitly rejected.
- D-05 and other unrelated decisions remain open. Approval does not authorize implementation, account provisioning, a paid service, production publication, contracts or funds.

## 8. Evidence consulted

Provider documentation was read on 2026-11-27; these are documented capabilities, not evidence of configuration in this app:

- Replit Clerk Auth and Replit Auth guidance, including first-admin role guidance; managed-status check described above.
- Replit official documentation lookup: dedicated Clerk app identities versus Replit-linked accounts; advanced settings require authorized dashboard access.
- [Clerk authentication options](https://clerk.com/docs/guides/configure/auth-strategies/sign-up-sign-in-options): password/email codes, MFA and production-plan caveats.
- [Clerk MFA recovery](https://clerk.com/docs/guides/secure/mfa-recovery): backup codes, operator resets, no automatic session revocation.
- [Clerk reverification](https://clerk.com/docs/guides/secure/reverification): factor freshness and possible first-factor downgrade.
- [Clerk user exports](https://clerk.com/docs/guides/development/migrating/export-from-clerk): credential/metadata export differences and backup-code exclusion.
