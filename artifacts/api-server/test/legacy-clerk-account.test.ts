import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { appUsers, db } from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import {
  ensureLegacyAppUserForPasswordReset,
  selectVerifiedLegacyClerkAccount,
} from "../src/lib/legacy-clerk-account";

const accountIds: string[] = [];

after(async () => {
  if (accountIds.length) await db.delete(appUsers).where(inArray(appUsers.clerkUserId, accountIds));
});

const verified = (email: string, id = "email-primary") => ({
  id,
  emailAddress: email,
  verification: { status: "verified", verifiedAt: new Date("2026-01-01T00:00:00Z") },
});

test("legacy recovery selects only one verified primary email and preserves its account ID", () => {
  const match = selectVerifiedLegacyClerkAccount([
    {
      id: "legacy-user-id",
      primaryEmailAddressId: "email-primary",
      createdAt: 1,
      emailAddresses: [verified("Legacy.User+tag@gmail.com")],
    },
    {
      id: "unverified-user",
      primaryEmailAddressId: "email-unverified",
      createdAt: 1,
      emailAddresses: [{ ...verified("legacyuser@gmail.com", "email-unverified"), verification: { status: "unverified", verifiedAt: null } }],
    },
  ], "legacyuser@gmail.com");

  assert.deepEqual(match, {
    userId: "legacy-user-id",
    email: "legacy.user+tag@gmail.com",
    verifiedAt: new Date("2026-01-01T00:00:00Z"),
  });
});

test("legacy recovery refuses ambiguous identities that normalize to the same mailbox", () => {
  const accounts = [
    ["first", "a.b+old@gmail.com"],
    ["second", "ab@gmail.com"],
  ].map(([id, email]) => ({
    id,
    primaryEmailAddressId: "email-primary",
    createdAt: 1,
    emailAddresses: [verified(email)],
  }));
  assert.equal(selectVerifiedLegacyClerkAccount(accounts, "ab@gmail.com"), null);
});

test("legacy password recovery keeps the original user ID and never inserts a duplicate", async () => {
  const userId = `legacy-recovery-${randomUUID()}`;
  const normalizedEmail = `${randomUUID()}@example.test`;
  accountIds.push(userId);
  const legacyAccount = {
    userId,
    email: normalizedEmail,
    verifiedAt: new Date("2026-01-01T00:00:00Z"),
  };

  const first = await ensureLegacyAppUserForPasswordReset(legacyAccount, normalizedEmail);
  const second = await ensureLegacyAppUserForPasswordReset(legacyAccount, normalizedEmail);
  assert.equal(first?.clerkUserId, userId);
  assert.equal(second?.clerkUserId, userId);
  assert.equal(second?.internalUserId, first?.internalUserId);
  assert.equal(second?.emailVerifiedAt?.toISOString(), legacyAccount.verifiedAt.toISOString());
  const rows = await db.select({ clerkUserId: appUsers.clerkUserId })
    .from(appUsers).where(eq(appUsers.normalizedEmail, normalizedEmail));
  assert.deepEqual(rows.map((row) => row.clerkUserId), [userId]);
});

test("legacy password recovery does not attach a second identity to an existing email account", async () => {
  const existingId = `legacy-recovery-existing-${randomUUID()}`;
  const requestedId = `legacy-recovery-other-${randomUUID()}`;
  const normalizedEmail = `${randomUUID()}@example.test`;
  accountIds.push(existingId);
  await db.insert(appUsers).values({
    clerkUserId: existingId,
    email: normalizedEmail,
    normalizedEmail,
    emailVerifiedAt: new Date(),
  });

  const recovered = await ensureLegacyAppUserForPasswordReset({
    userId: requestedId,
    email: normalizedEmail,
    verifiedAt: new Date(),
  }, normalizedEmail);
  assert.equal(recovered, null);
  const rows = await db.select({ clerkUserId: appUsers.clerkUserId })
    .from(appUsers).where(eq(appUsers.normalizedEmail, normalizedEmail));
  assert.deepEqual(rows.map((row) => row.clerkUserId), [existingId]);
});
