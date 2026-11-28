import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, referralLinks, referralRelationships } from "@workspace/db";

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function ensureReferralLink(
  tx: DbTransaction,
  ownerUserId: string,
) {
  const [existing] = await tx.select().from(referralLinks)
    .where(eq(referralLinks.ownerUserId, ownerUserId))
    .limit(1);
  if (existing) return existing;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = randomBytes(12).toString("base64url");
    const [created] = await tx.insert(referralLinks).values({ ownerUserId, code })
      .onConflictDoNothing()
      .returning();
    if (created) return created;
    const [concurrent] = await tx.select().from(referralLinks)
      .where(eq(referralLinks.ownerUserId, ownerUserId))
      .limit(1);
    if (concurrent) return concurrent;
  }

  throw new Error("A unique referral link could not be created.");
}

export async function attachReferralAttribution(
  tx: DbTransaction,
  referredUserId: string,
  rawReferralCode: string | undefined,
): Promise<"none" | "attached" | "not_applied"> {
  if (!rawReferralCode) return "none";
  const code = rawReferralCode.trim();
  if (!/^[A-Za-z0-9_-]{12,32}$/.test(code)) return "not_applied";

  const [link] = await tx.select().from(referralLinks)
    .where(eq(referralLinks.code, code))
    .limit(1);
  if (!link || link.ownerUserId === referredUserId) return "not_applied";

  const visited = new Set([referredUserId]);
  let ancestorId: string | null = link.ownerUserId;
  while (ancestorId) {
    if (visited.has(ancestorId)) return "not_applied";
    visited.add(ancestorId);
    const [parent] = await tx.select({
      referrerUserId: referralRelationships.referrerUserId,
    }).from(referralRelationships)
      .where(eq(referralRelationships.referredUserId, ancestorId))
      .limit(1);
    ancestorId = parent?.referrerUserId ?? null;
  }

  const [created] = await tx.insert(referralRelationships).values({
    referredUserId,
    referrerUserId: link.ownerUserId,
    referralCode: link.code,
  }).onConflictDoNothing().returning();
  return created ? "attached" : "not_applied";
}
