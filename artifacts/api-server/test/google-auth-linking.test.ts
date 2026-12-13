import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, describe, it } from "node:test";
import { eq } from "drizzle-orm";
import {
  appAuthIdentities,
  appSessions,
  appUsers,
  db,
  referralLinks,
  referralRelationships,
} from "@workspace/db";
import { HttpError } from "../src/middlewares/errors";
import { normalizeEmailAddress } from "../src/lib/email-address";
import { hasVerifiedGoogleExternalAccount, resolveGoogleAppAccount } from "../src/lib/google-auth-linking";

const createdUserIds: string[] = [];
const externalIdentityIds: string[] = [];

after(async () => {
  for (const userId of [...createdUserIds].reverse()) {
    await db.delete(appSessions).where(eq(appSessions.userId, userId));
    await db.delete(appUsers).where(eq(appUsers.clerkUserId, userId));
  }
  for (const identityId of externalIdentityIds) {
    await db.delete(appAuthIdentities).where(eq(appAuthIdentities.clerkUserId, identityId));
  }
});

async function createUser(email: string, userId = `local_test_${randomUUID()}`) {
  const normalizedEmail = normalizeEmailAddress(email);
  const [user] = await db.insert(appUsers).values({
    clerkUserId: userId,
    email,
    normalizedEmail,
    passwordHash: "existing-password-hash",
    emailVerifiedAt: new Date("2026-01-01T00:00:00.000Z"),
    countryName: "India",
    countryCode: "IN",
    marketingSubscribed: true,
  }).returning();
  assert.ok(user);
  createdUserIds.push(userId);
  return user;
}

describe("Google identity exchange links app accounts safely", () => {
  it("accepts verified Google external accounts with either oauth_google or google provider names", () => {
    const target = normalizeEmailAddress("Member.Name+test@gmail.com");
    assert.equal(hasVerifiedGoogleExternalAccount([
      { provider: "oauth_google", emailAddress: "membername@gmail.com", verification: { status: "verified" } },
    ], target), true);
    assert.equal(hasVerifiedGoogleExternalAccount([
      { provider: "google", emailAddress: "membername@gmail.com", verification: { status: "verified" } },
    ], target), true);
    assert.equal(hasVerifiedGoogleExternalAccount([
      { provider: "oauth_google", emailAddress: "membername@gmail.com", verification: { status: "unverified" } },
    ], target), false);
    assert.equal(hasVerifiedGoogleExternalAccount([
      { provider: "oauth_github", emailAddress: "membername@gmail.com", verification: { status: "verified" } },
    ], target), false);
    assert.equal(hasVerifiedGoogleExternalAccount([
      { provider: "oauth_google", emailAddress: "other@gmail.com", verification: { status: "verified" } },
    ], target), false);
  });

  it("links a verified Google identity to an existing app account without changing its IDs or referral data", async () => {
    const canonical = await createUser(`google-link-${randomUUID()}@example.test`);
    const referred = await createUser(`google-referred-${randomUUID()}@example.test`);
    const externalId = `user_google_${randomUUID()}`;
    externalIdentityIds.push(externalId);
    const referralCode = `test-${randomUUID()}`;

    await db.insert(referralLinks).values({ ownerUserId: canonical.clerkUserId, code: referralCode });
    await db.insert(referralRelationships).values({
      referredUserId: referred.clerkUserId,
      referrerUserId: canonical.clerkUserId,
      referralCode,
    });

    const result = await resolveGoogleAppAccount({
      clerkUserId: externalId,
      email: canonical.email!,
      mode: "signin",
      verifiedAt: new Date(),
    });
    assert.equal(result.user.clerkUserId, canonical.clerkUserId);
    assert.equal(result.user.internalUserId, canonical.internalUserId);
    assert.equal(result.user.passwordHash, canonical.passwordHash);
    assert.equal(result.user.marketingSubscribed, canonical.marketingSubscribed);

    const repeated = await resolveGoogleAppAccount({
      clerkUserId: externalId,
      email: canonical.email!,
      mode: "signin",
      verifiedAt: new Date(),
    });
    assert.equal(repeated.user.clerkUserId, canonical.clerkUserId);
    assert.equal(repeated.created, false);

    const [savedIdentity] = await db.select().from(appAuthIdentities)
      .where(eq(appAuthIdentities.clerkUserId, externalId));
    assert.equal(savedIdentity?.appUserId, canonical.clerkUserId);
    const [savedLink] = await db.select().from(referralLinks)
      .where(eq(referralLinks.ownerUserId, canonical.clerkUserId));
    assert.equal(savedLink?.code, referralCode);
    const [savedRelationship] = await db.select().from(referralRelationships)
      .where(eq(referralRelationships.referredUserId, referred.clerkUserId));
    assert.equal(savedRelationship?.referrerUserId, canonical.clerkUserId);
  });

  it("does not create an app account for an unknown Google sign-in", async () => {
    const externalId = `user_google_${randomUUID()}`;
    externalIdentityIds.push(externalId);
    const email = `unknown-google-${randomUUID()}@example.test`;

    await assert.rejects(
      resolveGoogleAppAccount({
        clerkUserId: externalId,
        email,
        mode: "signin",
        verifiedAt: new Date(),
      }),
      (error: unknown) => error instanceof HttpError && error.code === "GOOGLE_ACCOUNT_NOT_REGISTERED",
    );
    const [user] = await db.select().from(appUsers)
      .where(eq(appUsers.normalizedEmail, normalizeEmailAddress(email)));
    assert.equal(user, undefined);
  });

  it("creates one app account for a new Google sign-up and reuses it on the next exchange", async () => {
    const externalId = `user_google_${randomUUID()}`;
    externalIdentityIds.push(externalId);
    const email = `new-google-${randomUUID()}@example.test`;

    const first = await resolveGoogleAppAccount({
      clerkUserId: externalId,
      email,
      mode: "signup",
      countryCode: "IN",
      verifiedAt: new Date(),
    });
    createdUserIds.push(first.user.clerkUserId);
    assert.equal(first.created, true);
    assert.equal(first.user.email, email);
    assert.equal(first.user.countryCode, "IN");
    assert.equal(first.user.passwordHash, null);

    const second = await resolveGoogleAppAccount({
      clerkUserId: externalId,
      email,
      mode: "signup",
      countryCode: "US",
      verifiedAt: new Date(),
    });
    assert.equal(second.user.clerkUserId, first.user.clerkUserId);
    assert.equal(second.created, false);
    assert.equal(second.user.countryCode, "IN");

    const matches = await db.select().from(appUsers)
      .where(eq(appUsers.normalizedEmail, normalizeEmailAddress(email)));
    assert.equal(matches.length, 1);
  });

  it("serializes simultaneous sign-ups for one verified email instead of creating duplicates", async () => {
    const externalIds = [`user_google_${randomUUID()}`, `user_google_${randomUUID()}`];
    externalIdentityIds.push(...externalIds);
    const email = `google-race-${randomUUID()}@example.test`;
    const results = await Promise.all(externalIds.map((clerkUserId) => resolveGoogleAppAccount({
      clerkUserId,
      email,
      mode: "signup",
      countryCode: "IN",
      verifiedAt: new Date(),
    })));
    const [first, second] = results;
    assert.ok(first);
    assert.ok(second);
    assert.equal(first.user.clerkUserId, second.user.clerkUserId);
    assert.equal(Number(first.created) + Number(second.created), 1);
    createdUserIds.push(first.user.clerkUserId);

    const matchingUsers = await db.select().from(appUsers)
      .where(eq(appUsers.normalizedEmail, normalizeEmailAddress(email)));
    const matchingIdentities = await db.select().from(appAuthIdentities)
      .where(eq(appAuthIdentities.appUserId, first.user.clerkUserId));
    assert.equal(matchingUsers.length, 1);
    assert.equal(matchingIdentities.length, 2);
  });

  it("refuses to move a Google identity that already points at a different account", async () => {
    const linked = await createUser(`google-owner-${randomUUID()}@example.test`);
    const other = await createUser(`google-other-${randomUUID()}@example.test`);
    const externalId = `user_google_${randomUUID()}`;
    externalIdentityIds.push(externalId);
    await db.insert(appAuthIdentities).values({
      clerkUserId: externalId,
      appUserId: linked.clerkUserId,
    });

    await assert.rejects(
      resolveGoogleAppAccount({
        clerkUserId: externalId,
        email: other.email!,
        mode: "signin",
        verifiedAt: new Date(),
      }),
      (error: unknown) => error instanceof HttpError && error.code === "GOOGLE_IDENTITY_CONFLICT",
    );
  });
});
