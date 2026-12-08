import { and, eq } from "drizzle-orm";
import {
  campaignReferralRewards,
  campaignTaskCompletions,
  referralRelationships,
  type db,
} from "@workspace/db";

const TOKEN_SCALE = 10n ** 18n;
const TOKEN_AMOUNT_PATTERN = /^\d+(?:\.\d{1,18})?$/;

function tokenAmountToUnits(amount: string): bigint {
  if (!TOKEN_AMOUNT_PATTERN.test(amount)) {
    throw new RangeError("Referral rewards must be a non-negative amount with at most 18 decimal places.");
  }
  const [whole, fraction = ""] = amount.split(".");
  return BigInt(whole) * TOKEN_SCALE + BigInt(fraction.padEnd(18, "0") || "0");
}

export function isPositiveReferralRewardAmount(amount: string): boolean {
  return tokenAmountToUnits(amount) > 0n;
}

export function splitReferralRewardAmount(totalAmount: string): {
  perLevelAmount: string;
  roundingRemainder: string;
} {
  const totalUnits = tokenAmountToUnits(totalAmount);
  const perLevelUnits = totalUnits / 5n;
  const remainderUnits = totalUnits % 5n;
  return {
    perLevelAmount: formatTokenUnits(perLevelUnits),
    roundingRemainder: formatTokenUnits(remainderUnits),
  };
}

export function buildReferralRewardEntries(input: {
  campaignId: string;
  referredUserId: string;
  sourceCompletionId: string;
  referralRewardAmount: string;
  tokenSymbol: string;
  referrerIds: readonly string[];
}): Array<typeof campaignReferralRewards.$inferInsert> {
  if (input.referrerIds.length > 5) {
    throw new RangeError("A referral reward chain can contain no more than five levels.");
  }
  const share = splitReferralRewardAmount(input.referralRewardAmount).perLevelAmount;
  return Array.from({ length: 5 }, (_, index) => {
    const beneficiaryUserId = input.referrerIds[index] ?? null;
    return {
      campaignId: input.campaignId,
      referredUserId: input.referredUserId,
      beneficiaryUserId,
      sourceCompletionId: input.sourceCompletionId,
      level: index + 1,
      rewardAmount: share,
      tokenSymbol: input.tokenSymbol,
      status: beneficiaryUserId ? "accrued" : "undistributed",
    };
  });
}

function formatTokenUnits(units: bigint): string {
  const whole = units / TOKEN_SCALE;
  const fraction = (units % TOKEN_SCALE).toString().padStart(18, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function accrueReferralRewardsForTaskCompletion(
  tx: DbTransaction,
  input: {
    campaignId: string;
    referredUserId: string;
    sourceCompletionId: string;
    referralRewardAmount: string;
    tokenSymbol: string;
  },
): Promise<boolean> {
  const [completion] = await tx.select({
    verificationStatus: campaignTaskCompletions.verificationStatus,
  }).from(campaignTaskCompletions)
    .where(and(
      eq(campaignTaskCompletions.id, input.sourceCompletionId),
      eq(campaignTaskCompletions.campaignId, input.campaignId),
      eq(campaignTaskCompletions.userClerkId, input.referredUserId),
    ))
    .limit(1);
  if (completion?.verificationStatus !== "verified") return false;

  const totalUnits = tokenAmountToUnits(input.referralRewardAmount);
  if (totalUnits === 0n) return false;

  const [directRelationship] = await tx.select({
    referrerUserId: referralRelationships.referrerUserId,
  }).from(referralRelationships)
    .where(eq(referralRelationships.referredUserId, input.referredUserId))
    .limit(1);
  if (!directRelationship) return false;

  const ancestors = new Set([input.referredUserId]);
  const referrerIds: string[] = [];
  let descendantId = input.referredUserId;
  for (let depth = 1; depth <= 5; depth += 1) {
    const [relationship] = await tx.select({
      referrerUserId: referralRelationships.referrerUserId,
    }).from(referralRelationships)
      .where(eq(referralRelationships.referredUserId, descendantId))
      .limit(1);
    const beneficiaryUserId = relationship?.referrerUserId ?? null;
    if (!beneficiaryUserId) break;
    if (ancestors.has(beneficiaryUserId)) {
      throw new Error("Referral graph cycle detected while accruing campaign rewards.");
    }
    ancestors.add(beneficiaryUserId);
    referrerIds.push(beneficiaryUserId);
    descendantId = beneficiaryUserId;
  }

  const rows = buildReferralRewardEntries({ ...input, referrerIds });
  // The configured total is one referral event's allocation. A missing ancestor's
  // share is recorded as undistributed and is not shifted to another level.
  const inserted = await tx.insert(campaignReferralRewards).values(rows)
    .onConflictDoNothing()
    .returning({ status: campaignReferralRewards.status });
  return inserted.some((reward) => reward.status === "accrued");
}
