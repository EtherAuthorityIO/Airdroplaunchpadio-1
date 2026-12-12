import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, it } from "node:test";
import { eq } from "drizzle-orm";
import {
  appAuthIdentities,
  appUsers,
  communityActivities,
  db,
  referralLinks,
  referralRelationships,
  signupEmailOtpChallenges,
  userTelegramOnboarding,
  userWallets,
} from "@workspace/db";
import { HttpError } from "../src/middlewares/errors";
import { normalizeEmailAddress } from "../src/lib/email-address";
import { syncRegisteredAccount } from "../src/lib/registered-account";

const testIds: { canonicalId: string; sponsorId: string; clerkIdentityId: string; canonicalEmail: string }[] = [];

after(async () => {
  for (const { canonicalId, sponsorId, clerkIdentityId, canonicalEmail } of testIds) {
    await db.delete(signupEmailOtpChallenges)
      .where(eq(signupEmailOtpChallenges.normalizedEmail, normalizeEmailAddress(canonicalEmail)));
    await db.delete(appAuthIdentities).where(eq(appAuthIdentities.clerkUserId, clerkIdentityId));
    await db.delete(communityActivities).where(eq(communityActivities.actorUserId, canonicalId));
    await db.delete(userTelegramOnboarding).where(eq(userTelegramOnboarding.clerkUserId, canonicalId));
    await db.delete(userWallets).where(eq(userWallets.clerkUserId, canonicalId));
    await db.delete(referralRelationships).where(eq(referralRelationships.referredUserId, canonicalId));
    await db.delete(referralLinks).where(eq(referralLinks.ownerUserId, canonicalId));
    await db.delete(appUsers).where(eq(appUsers.clerkUserId, canonicalId));
    await db.delete(appUsers).where(eq(appUsers.clerkUserId, sponsorId));
  }
});

it("links a verified Google/Clerk identity to the existing canonical account without changing user history", async () => {
  const suffix = randomUUID().replaceAll("-", "");
  const canonicalId = `local_${suffix}`;
  const sponsorId = `local_sponsor_${suffix}`;
  const clerkIdentityId = `user_google_${suffix}`;
  const canonicalEmail = `google-link-${suffix}@example.com`;
  const sponsorEmail = `google-sponsor-${suffix}@example.com`;
  const canonicalNormalizedEmail = normalizeEmailAddress(canonicalEmail);
  const now = new Date();
  testIds.push({ canonicalId, sponsorId, clerkIdentityId, canonicalEmail });

  await db.insert(appUsers).values([
    {
      clerkUserId: canonicalId,
      email: canonicalEmail,
      normalizedEmail: canonicalNormalizedEmail,
      passwordHash: "existing-password-hash",
      emailVerifiedAt: now,
      countryName: "India",
      countryCode: "IN",
    },
    {
      clerkUserId: sponsorId,
      email: sponsorEmail,
      normalizedEmail: normalizeEmailAddress(sponsorEmail),
      emailVerifiedAt: now,
      countryName: "India",
      countryCode: "IN",
    },
  ]);
  await db.insert(referralLinks).values({ ownerUserId: canonicalId, code: `ref-${suffix}` });
  await db.insert(referralRelationships).values({
    referredUserId: canonicalId,
    referrerUserId: sponsorId,
    referralCode: `sponsor-${suffix}`,
  });
  await db.insert(userWallets).values({
    clerkUserId: canonicalId,
    networkId: "ethereum",
    address: `0x${suffix.slice(0, 40)}`,
  });
  await db.insert(userTelegramOnboarding).values({
    clerkUserId: canonicalId,
    telegramUserId: `telegram-${suffix}`,
    telegramUsername: `user_${suffix.slice(0, 12)}`,
    normalizedTelegramUsername: `user_${suffix.slice(0, 12)}`,
    telegramVerificationStatus: "verified",
    telegramVerifiedAt: now,
    accountConfirmedAt: now,
    onboardingCompletedAt: now,
  });

  const first = await syncRegisteredAccount(
    clerkIdentityId,
    `incoming-referral-${suffix}`,
    undefined,
    undefined,
    async () => ({
      email: canonicalEmail,
      normalizedEmail: canonicalNormalizedEmail,
      verifiedAt: now,
    }),
  );

  assert.equal(first.account.clerkUserId, canonicalId);
  assert.equal(first.referralAttribution, "not_applied");
  const [link] = await db.select().from(appAuthIdentities)
    .where(eq(appAuthIdentities.clerkUserId, clerkIdentityId));
  assert.equal(link?.appUserId, canonicalId);

  const [account] = await db.select().from(appUsers)
    .where(eq(appUsers.clerkUserId, canonicalId));
  assert.equal(account?.email, canonicalEmail);
  assert.equal(account?.normalizedEmail, canonicalNormalizedEmail);
  assert.equal(account?.passwordHash, "existing-password-hash");
  assert.equal(account?.countryCode, "IN");

  const [relationship] = await db.select().from(referralRelationships)
    .where(eq(referralRelationships.referredUserId, canonicalId));
  assert.equal(relationship?.referrerUserId, sponsorId);
  assert.equal(relationship?.referralCode, `sponsor-${suffix}`);
  const [wallet] = await db.select().from(userWallets)
    .where(eq(userWallets.clerkUserId, canonicalId));
  assert.equal(wallet?.address, `0x${suffix.slice(0, 40)}`);
  const [telegram] = await db.select().from(userTelegramOnboarding)
    .where(eq(userTelegramOnboarding.clerkUserId, canonicalId));
  assert.equal(telegram?.telegramUserId, `telegram-${suffix}`);
  assert.equal(telegram?.telegramUsername, `user_${suffix.slice(0, 12)}`);

  const second = await syncRegisteredAccount(
    clerkIdentityId,
    undefined,
    undefined,
    undefined,
    async () => ({
      email: `changed-${suffix}@example.com`,
      normalizedEmail: normalizeEmailAddress(`changed-${suffix}@example.com`),
      verifiedAt: new Date(now.getTime() + 1_000),
    }),
  );
  assert.equal(second.account.clerkUserId, canonicalId);
  const [changedEmailAccount] = await db.select().from(appUsers)
    .where(eq(appUsers.normalizedEmail, normalizeEmailAddress(`changed-${suffix}@example.com`)));
  assert.equal(changedEmailAccount, undefined);
});

it("keeps the signup OTP gate and referral attribution for a new Google account", async () => {
  const suffix = randomUUID().replaceAll("-", "");
  const clerkIdentityId = `user_google_new_${suffix}`;
  const sponsorId = `local_sponsor_new_${suffix}`;
  const email = `google-new-${suffix}@example.com`;
  const normalizedEmail = normalizeEmailAddress(email);
  const referralCode = `ref-${suffix.slice(0, 20)}`;
  const now = new Date();
  testIds.push({
    canonicalId: clerkIdentityId,
    sponsorId,
    clerkIdentityId,
    canonicalEmail: email,
  });

  await db.insert(appUsers).values({
    clerkUserId: sponsorId,
    email: `google-sponsor-new-${suffix}@example.com`,
    normalizedEmail: normalizeEmailAddress(`google-sponsor-new-${suffix}@example.com`),
    emailVerifiedAt: now,
    countryName: "India",
    countryCode: "IN",
  });
  await db.insert(referralLinks).values({ ownerUserId: sponsorId, code: referralCode });

  const readVerifiedEmail = async () => ({ email, normalizedEmail, verifiedAt: now });
  await assert.rejects(
    syncRegisteredAccount(clerkIdentityId, referralCode, "IN", "referral_link", readVerifiedEmail),
    (error: unknown) => error instanceof HttpError && error.code === "SIGNUP_EMAIL_OTP_REQUIRED",
  );
  const [beforeOtp] = await db.select().from(appUsers)
    .where(eq(appUsers.clerkUserId, clerkIdentityId));
  assert.equal(beforeOtp, undefined);

  await db.insert(signupEmailOtpChallenges).values({
    email,
    normalizedEmail,
    codeHash: "already-verified-test-hash",
    requesterIpHash: "test-requester-hash",
    expiresAt: new Date(now.getTime() + 10 * 60_000),
    verifiedAt: now,
  });
  const result = await syncRegisteredAccount(
    clerkIdentityId,
    referralCode,
    "IN",
    "referral_link",
    readVerifiedEmail,
  );

  assert.equal(result.account.clerkUserId, clerkIdentityId);
  assert.equal(result.referralAttribution, "attached");
  const [relationship] = await db.select().from(referralRelationships)
    .where(eq(referralRelationships.referredUserId, clerkIdentityId));
  assert.equal(relationship?.referrerUserId, sponsorId);
  const [challenge] = await db.select().from(signupEmailOtpChallenges)
    .where(eq(signupEmailOtpChallenges.normalizedEmail, normalizedEmail));
  assert.ok(challenge?.consumedAt);
});
