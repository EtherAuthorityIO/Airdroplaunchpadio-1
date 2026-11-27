---
name: Drop Connect signup verification
description: Product decision for how Drop Connect verifies new email registrations.
---

Drop Connect keeps Clerk for sign-in and requires a separate app-level email OTP before a new Clerk registration. Clerk's own email verification link still follows signup; this OTP is not an email-OTP login factor.

**Why:** the user selected "Add OTP before Clerk signup" after learning Clerk's managed flow does not provide email OTP sign-in or registration.

**How to apply:** preserve this pre-signup OTP flow when changing registration. Do not silently move it to every login or replace Clerk; ask before changing the identity provider or verification policy.
