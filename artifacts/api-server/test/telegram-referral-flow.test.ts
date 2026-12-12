import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  appUsers,
  db,
  referralLinks,
  referralRelationships,
  referralSponsorAuditLogs,
  telegramOnboardingSettings,
  userTelegramHandleHistory,
  userTelegramOnboarding,
} from "@workspace/db";
import {
  attachReferralAttribution,
  ensureReferralLink,
  recordTelegramHandleChange,
  resolveDefaultSponsor,
  resolveReferralSponsor,
  wouldCreateReferralCycle,
} from "../src/lib/referral-profile";

test("Telegram-centric referral identity, permanent internal ID, handle history, default sponsor, and 5-level continuity", async () => {
  const runId = randomUUID().slice(0, 8);
  const companyId = `test_company_${runId}`;
  const aliceId = `test_alice_${runId}`;
  const bobId = `test_bob_${runId}`;
  const carolId = `test_carol_${runId}`;
  const daveId = `test_dave_${runId}`;
  const allIds = [companyId, aliceId, bobId, carolId, daveId];

  const [priorSettings] = await db.select().from(telegramOnboardingSettings)
    .where(eq(telegramOnboardingSettings.id, "primary"))
    .limit(1);

  try {
    // 1. Create active users and verify every user gets a unique permanent internal_user_id UUID
    await db.insert(appUsers).values([
      {
        clerkUserId: companyId,
        email: `company_${runId}@example.com`,
        normalizedEmail: `company_${runId}@example.com`,
        emailVerifiedAt: new Date(),
        role: "admin",
        status: "active",
      },
      {
        clerkUserId: aliceId,
        email: `alice_${runId}@example.com`,
        normalizedEmail: `alice_${runId}@example.com`,
        emailVerifiedAt: new Date(),
        role: "user",
        status: "active",
      },
      {
        clerkUserId: bobId,
        email: `bob_${runId}@example.com`,
        normalizedEmail: `bob_${runId}@example.com`,
        emailVerifiedAt: new Date(),
        role: "user",
        status: "active",
      },
      {
        clerkUserId: carolId,
        email: `carol_${runId}@example.com`,
        normalizedEmail: `carol_${runId}@example.com`,
        emailVerifiedAt: new Date(),
        role: "user",
        status: "active",
      },
      {
        clerkUserId: daveId,
        email: `dave_${runId}@example.com`,
        normalizedEmail: `dave_${runId}@example.com`,
        emailVerifiedAt: new Date(),
        role: "user",
        status: "active",
      },
    ]);

    const insertedUsers = await Promise.all(
      allIds.map(async (id) => {
        const [u] = await db.select().from(appUsers).where(eq(appUsers.clerkUserId, id)).limit(1);
        return u;
      }),
    );
    const internalIds = new Set(insertedUsers.map((u) => u?.internalUserId));
    assert.equal(internalIds.size, allIds.length, "Every user must receive a unique permanent internalUserId UUID");
    const aliceInitialInternalId = insertedUsers[1]!.internalUserId;

    // 2. Configure company main Telegram handle & default sponsor
    await db.transaction(async (tx) => {
      await ensureReferralLink(tx, companyId);
      await ensureReferralLink(tx, aliceId);
      await tx.insert(userTelegramOnboarding).values({
        clerkUserId: companyId,
        telegramUserId: `900001${Math.floor(Math.random() * 100000)}`,
        telegramUsername: `OfficialMain_${runId}`,
        normalizedTelegramUsername: `officialmain_${runId}`,
        telegramVerificationStatus: "verified",
        telegramVerifiedAt: new Date(),
        onboardingCompletedAt: new Date(),
      });
      await tx.insert(userTelegramOnboarding).values({
        clerkUserId: aliceId,
        telegramUserId: `900002${Math.floor(Math.random() * 100000)}`,
        telegramUsername: `AliceV1_${runId}`,
        normalizedTelegramUsername: `alicev1_${runId}`,
        telegramVerificationStatus: "verified",
        telegramVerifiedAt: new Date(),
        onboardingCompletedAt: new Date(),
      });
      await recordTelegramHandleChange(tx, {
        clerkUserId: aliceId,
        telegramUserId: "900002",
        newUsername: `AliceV1_${runId}`,
        changeSource: "telegram_verification",
        changedByUserId: aliceId,
      });
    });

    await db.insert(telegramOnboardingSettings).values({
      id: "primary",
      companyTelegramHandle: `OfficialMain_${runId}`,
      qrCodeEnabled: true,
      defaultSponsorUserId: companyId,
    }).onConflictDoUpdate({
      target: telegramOnboardingSettings.id,
      set: {
        companyTelegramHandle: `OfficialMain_${runId}`,
        qrCodeEnabled: true,
        defaultSponsorUserId: companyId,
      },
    });

    const [aliceLink] = await db.select().from(referralLinks).where(eq(referralLinks.ownerUserId, aliceId)).limit(1);
    assert.ok(aliceLink?.code, "Alice must have a permanent referral code");

    // 3. Sponsor resolution works by @handle, bare handle, legacy code, and default sponsor fallback
    const resolvedByAt = await resolveReferralSponsor(db, `@AliceV1_${runId}`);
    assert.equal(resolvedByAt?.clerkUserId, aliceId);
    assert.equal(resolvedByAt?.internalUserId, aliceInitialInternalId);
    assert.equal(resolvedByAt?.referralId, `@AliceV1_${runId}`);

    const resolvedByCode = await resolveReferralSponsor(db, aliceLink.code);
    assert.equal(resolvedByCode?.clerkUserId, aliceId);

    const defaultSponsor = await resolveDefaultSponsor(db);
    assert.equal(defaultSponsor?.clerkUserId, companyId);
    assert.equal(defaultSponsor?.isDefaultSponsor, true);

    // 4. Registration attribution: Bob via Alice's handle, Carol via blank (default sponsor), Dave via user-edited Bob/Alice
    await db.transaction(async (tx) => {
      const bobAttr = await attachReferralAttribution(tx, bobId, `@AliceV1_${runId}`, "referral_link");
      assert.equal(bobAttr, "attached");

      const carolAttr = await attachReferralAttribution(tx, carolId, undefined);
      assert.equal(carolAttr, "attached");

      const daveAttr = await attachReferralAttribution(tx, daveId, aliceLink.code, "user_edited");
      assert.equal(daveAttr, "attached");

      // Sponsor is fixed after registration: second attempt must not overwrite
      const duplicateAttempt = await attachReferralAttribution(tx, bobId, companyId, "user_edited");
      assert.equal(duplicateAttempt, "not_applied");
    });

    const [bobRel] = await db.select().from(referralRelationships).where(eq(referralRelationships.referredUserId, bobId)).limit(1);
    const [carolRel] = await db.select().from(referralRelationships).where(eq(referralRelationships.referredUserId, carolId)).limit(1);
    const [daveRel] = await db.select().from(referralRelationships).where(eq(referralRelationships.referredUserId, daveId)).limit(1);
    assert.equal(bobRel?.referrerUserId, aliceId);
    assert.equal(carolRel?.referrerUserId, companyId, "Blank referral must assign configured company default sponsor");
    assert.equal(daveRel?.referrerUserId, aliceId);

    // Cycle detection prevents self-referral and ancestor loops
    assert.equal(await wouldCreateReferralCycle(db, aliceId, aliceId), true);
    assert.equal(await wouldCreateReferralCycle(db, aliceId, bobId), true);
    assert.equal(await wouldCreateReferralCycle(db, carolId, bobId), false);

    // 5. Alice changes her Telegram handle to @AliceV2_<runId>:
    //    - permanent internalUserId unchanged
    //    - previous handle recorded in history
    //    - old referral link (@AliceV1) AND new referral link (@AliceV2) BOTH resolve to Alice!
    await db.transaction(async (tx) => {
      await tx.update(userTelegramOnboarding).set({
        telegramUsername: `AliceV2_${runId}`,
        normalizedTelegramUsername: `alicev2_${runId}`,
      }).where(eq(userTelegramOnboarding.clerkUserId, aliceId));

      const change = await recordTelegramHandleChange(tx, {
        clerkUserId: aliceId,
        telegramUserId: "900002",
        newUsername: `AliceV2_${runId}`,
        changeSource: "user_profile_update",
        changedByUserId: aliceId,
        reason: "User updated Telegram handle from profile.",
      });
      assert.equal(change.changed, true);
      assert.equal(change.previousUsername, `AliceV1_${runId}`);
      assert.equal(change.currentUsername, `AliceV2_${runId}`);
    });

    const [aliceAfter] = await db.select().from(appUsers).where(eq(appUsers.clerkUserId, aliceId)).limit(1);
    assert.equal(aliceAfter?.internalUserId, aliceInitialInternalId, "Permanent internalUserId must never change");

    const oldHandleResolved = await resolveReferralSponsor(db, `AliceV1_${runId}`);
    const newHandleResolved = await resolveReferralSponsor(db, `AliceV2_${runId}`);
    assert.equal(oldHandleResolved?.clerkUserId, aliceId, "Old Telegram handle link must keep resolving to original sponsor");
    assert.equal(newHandleResolved?.clerkUserId, aliceId, "New Telegram handle link must resolve to sponsor");

    const historyRows = await db.select().from(userTelegramHandleHistory)
      .where(eq(userTelegramHandleHistory.clerkUserId, aliceId));
    assert.equal(historyRows.length, 2, "Both previous and current handles must be retained in history");
    assert.equal(historyRows.filter((r) => r.activeUntil === null).length, 1);

    const auditRows = await db.select().from(referralSponsorAuditLogs)
      .where(eq(referralSponsorAuditLogs.referredUserId, carolId));
    assert.equal(auditRows[0]?.assignmentSource, "default_sponsor");
  } finally {
    // Restore original settings & clean up test records
    if (priorSettings) {
      await db.update(telegramOnboardingSettings).set({
        companyTelegramHandle: priorSettings.companyTelegramHandle,
        qrCodeEnabled: priorSettings.qrCodeEnabled,
        defaultSponsorUserId: priorSettings.defaultSponsorUserId,
      }).where(eq(telegramOnboardingSettings.id, "primary"));
    }
    for (const id of [daveId, carolId, bobId, aliceId, companyId]) {
      await db.delete(referralSponsorAuditLogs).where(eq(referralSponsorAuditLogs.referredUserId, id));
      await db.delete(userTelegramHandleHistory).where(eq(userTelegramHandleHistory.clerkUserId, id));
      await db.delete(userTelegramOnboarding).where(eq(userTelegramOnboarding.clerkUserId, id));
      await db.delete(referralRelationships).where(eq(referralRelationships.referredUserId, id));
      await db.delete(referralLinks).where(eq(referralLinks.ownerUserId, id));
      await db.delete(appUsers).where(eq(appUsers.clerkUserId, id));
    }
  }
});
