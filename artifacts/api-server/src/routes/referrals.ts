import { and, count, desc, eq, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  campaignReferralRewards,
  campaignTaskCompletions,
  db,
  projectCampaigns,
  referralLinks,
} from "@workspace/db";
import { GetReferralDashboardResponse } from "@workspace/api-zod";
import { ensureReferralLink } from "../lib/referral-profile";
import { requireCompletedOnboarding } from "../lib/telegram-onboarding";

const router: IRouter = Router();
const REFERRAL_PAGE_SIZE = 50;

router.get("/account/referrals", async (req, res): Promise<void> => {
  const account = await requireCompletedOnboarding(req);
  const link = await db.transaction((tx) => ensureReferralLink(tx, account.clerkUserId));

  const countsResult = await db.execute(sql<{
    level: number;
    referral_count: number;
  }[]>`
    WITH RECURSIVE referral_tree AS (
      SELECT referred_user_id, 1 AS level
      FROM referral_relationships
      WHERE referrer_user_id = ${account.clerkUserId}
      UNION ALL
      SELECT relationship.referred_user_id, referral_tree.level + 1
      FROM referral_relationships AS relationship
      JOIN referral_tree ON relationship.referrer_user_id = referral_tree.referred_user_id
      WHERE referral_tree.level < 5
    )
    SELECT level, COUNT(*)::int AS referral_count
    FROM referral_tree
    GROUP BY level
  `);
  const levelCounts = new Map(countsResult.rows.map((row) => [Number(row.level), Number(row.referral_count)]));
  const levels = Array.from({ length: 5 }, (_, index) => {
    const level = index + 1;
    return { level, referralCount: levelCounts.get(level) ?? 0 };
  });
  const totalReferrals = levels.reduce((sum, level) => sum + level.referralCount, 0);

  const membersResult = await db.execute(sql<{
    member_code: string;
    level: number;
    joined_at: Date;
  }[]>`
    WITH RECURSIVE referral_tree AS (
      SELECT referred_user_id, 1 AS level, created_at
      FROM referral_relationships
      WHERE referrer_user_id = ${account.clerkUserId}
      UNION ALL
      SELECT relationship.referred_user_id, referral_tree.level + 1, relationship.created_at
      FROM referral_relationships AS relationship
      JOIN referral_tree ON relationship.referrer_user_id = referral_tree.referred_user_id
      WHERE referral_tree.level < 5
    )
    SELECT links.code AS member_code, referral_tree.level, referral_tree.created_at AS joined_at
    FROM referral_tree
    JOIN referral_links AS links ON links.owner_user_id = referral_tree.referred_user_id
    ORDER BY referral_tree.created_at DESC, links.code
    LIMIT ${REFERRAL_PAGE_SIZE}
  `);

  const rewardFilter = and(
    eq(campaignReferralRewards.beneficiaryUserId, account.clerkUserId),
    eq(campaignReferralRewards.status, "accrued"),
    eq(campaignTaskCompletions.verificationStatus, "verified"),
  );
  const [rewardCount] = await db.select({ total: count() })
    .from(campaignReferralRewards)
    .innerJoin(campaignTaskCompletions, eq(campaignTaskCompletions.id, campaignReferralRewards.sourceCompletionId))
    .where(rewardFilter);
  const rewardRows = await db.select({
    id: campaignReferralRewards.id,
    campaignId: campaignReferralRewards.campaignId,
    campaignName: projectCampaigns.name,
    referredMemberCode: referralLinks.code,
    level: campaignReferralRewards.level,
    rewardAmount: campaignReferralRewards.rewardAmount,
    tokenSymbol: campaignReferralRewards.tokenSymbol,
    status: campaignReferralRewards.status,
    createdAt: campaignReferralRewards.createdAt,
  }).from(campaignReferralRewards)
    .innerJoin(campaignTaskCompletions, eq(campaignTaskCompletions.id, campaignReferralRewards.sourceCompletionId))
    .innerJoin(projectCampaigns, eq(projectCampaigns.id, campaignReferralRewards.campaignId))
    .innerJoin(referralLinks, eq(referralLinks.ownerUserId, campaignReferralRewards.referredUserId))
    .where(rewardFilter)
    .orderBy(desc(campaignReferralRewards.createdAt))
    .limit(REFERRAL_PAGE_SIZE);

  const rewardTotals = await db.select({
    tokenSymbol: campaignReferralRewards.tokenSymbol,
    accruedAmount: sql<string>`COALESCE(SUM(${campaignReferralRewards.rewardAmount}), 0)::text`,
  }).from(campaignReferralRewards)
    .innerJoin(campaignTaskCompletions, eq(campaignTaskCompletions.id, campaignReferralRewards.sourceCompletionId))
    .where(rewardFilter)
    .groupBy(campaignReferralRewards.tokenSymbol);

  res.json(GetReferralDashboardResponse.parse({
    referralCode: link.code,
    totalReferrals,
    levels,
    members: membersResult.rows.map((row) => ({
      memberCode: row.member_code,
      level: Number(row.level),
      joinedAt: new Date(String(row.joined_at)).toISOString(),
    })),
    membersTotal: totalReferrals,
    membersHasMore: totalReferrals > REFERRAL_PAGE_SIZE,
    rewards: rewardRows.map((reward) => ({
      id: reward.id,
      campaignId: reward.campaignId,
      campaignName: reward.campaignName,
      referredMemberCode: reward.referredMemberCode,
      level: reward.level,
      rewardAmount: reward.rewardAmount,
      tokenSymbol: reward.tokenSymbol,
      status: reward.status,
      createdAt: reward.createdAt.toISOString(),
    })),
    rewardsTotal: Number(rewardCount?.total ?? 0),
    rewardsHasMore: Number(rewardCount?.total ?? 0) > REFERRAL_PAGE_SIZE,
    totals: rewardTotals,
  }));
});

export default router;
