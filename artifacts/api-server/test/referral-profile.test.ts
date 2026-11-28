import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import {
  appUsers,
  db,
  referralRelationships,
} from "@workspace/db";
import { attachReferralAttribution, ensureReferralLink } from "../src/lib/referral-profile";

class RollbackReferralFixture extends Error {}

test("registration creates unique referral links and immutable five-level attribution", async () => {
  await assert.rejects(db.transaction(async (tx) => {
    const suffix = randomUUID();
    const userIds = Array.from({ length: 8 }, (_, index) => `ref-test-${suffix}-${index}`);
    for (const [index, clerkUserId] of userIds.entries()) {
      const email = `${clerkUserId}@example.invalid`;
      await tx.insert(appUsers).values({
        clerkUserId,
        email,
        normalizedEmail: email,
        emailVerifiedAt: new Date(),
      });
    }

    const links = new Map<string, string>();
    for (const clerkUserId of userIds) {
      const first = await ensureReferralLink(tx, clerkUserId);
      const second = await ensureReferralLink(tx, clerkUserId);
      assert.equal(second.code, first.code);
      links.set(clerkUserId, first.code);
    }
    assert.equal(new Set(links.values()).size, userIds.length);

    assert.equal(await attachReferralAttribution(tx, userIds[1], links.get(userIds[0])), "attached");
    assert.equal(await attachReferralAttribution(tx, userIds[2], links.get(userIds[0])), "attached");
    assert.equal(await attachReferralAttribution(tx, userIds[3], links.get(userIds[1])), "attached");
    for (let index = 4; index <= 6; index += 1) {
      assert.equal(
        await attachReferralAttribution(tx, userIds[index], links.get(userIds[index - 1])),
        "attached",
      );
    }
    assert.equal(await attachReferralAttribution(tx, userIds[7], undefined), "none");
    assert.equal(await attachReferralAttribution(tx, userIds[0], links.get(userIds[0])), "not_applied");
    assert.equal(await attachReferralAttribution(tx, userIds[1], links.get(userIds[2])), "not_applied");
    assert.equal(await attachReferralAttribution(tx, userIds[7], "invalid-code"), "not_applied");

    const parent = await tx.select({ referrerUserId: referralRelationships.referrerUserId })
      .from(referralRelationships)
      .where(eq(referralRelationships.referredUserId, userIds[1]))
      .limit(1);
    assert.equal(parent[0]?.referrerUserId, userIds[0]);
    const directInvites = await tx.select({ referredUserId: referralRelationships.referredUserId })
      .from(referralRelationships)
      .where(eq(referralRelationships.referrerUserId, userIds[0]));
    assert.equal(directInvites.length, 2);

    const chain: string[] = [];
    let current = userIds[6];
    for (let level = 0; level < 5; level += 1) {
      const [edge] = await tx.select({
        referrerUserId: referralRelationships.referrerUserId,
      }).from(referralRelationships)
        .where(eq(referralRelationships.referredUserId, current))
        .limit(1);
      if (!edge) break;
      chain.push(edge.referrerUserId);
      current = edge.referrerUserId;
    }
    assert.deepEqual(chain, [userIds[5], userIds[4], userIds[3], userIds[1], userIds[0]]);
    throw new RollbackReferralFixture("keep referral test data out of the development database");
  }), (error) => error instanceof RollbackReferralFixture);
});
