import { and, count, desc, eq, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  campaignReferralRewards,
  campaignTaskCompletions,
  db,
  projectCampaigns,
  referralLinks,
  referralRelationships,
  telegramOnboardingSettings,
  userTelegramOnboarding,
} from "@workspace/db";
import {
  GetReferralDashboardResponse,
  ResolveReferralSponsorQueryParams,
  ResolveReferralSponsorResponse,
} from "@workspace/api-zod";
import {
  ensureReferralLink,
  formatReferralId,
  normalizeTelegramHandle,
  resolveDefaultSponsor,
  resolveReferralSponsor,
} from "../lib/referral-profile";
import { requireCompletedOnboarding } from "../lib/telegram-onboarding";

const router: IRouter = Router();
const REFERRAL_PAGE_SIZE = 50;

router.get("/referrals/resolve", async (req, res): Promise<void> => {
  const parsed = ResolveReferralSponsorQueryParams.safeParse(req.query);
  const rawRef = parsed.success ? (parsed.data.ref?.trim() ?? "") : "";

  if (rawRef) {
    const sponsor = await resolveReferralSponsor(db, rawRef);
    if (!sponsor) {
      res.json(ResolveReferralSponsorResponse.parse({
        found: false,
        isDefaultSponsor: false,
        referralId: null,
        telegramUsername: null,
        canonicalCode: null,
      }));
      return;
    }
    res.json(ResolveReferralSponsorResponse.parse({
      found: true,
      isDefaultSponsor: sponsor.isDefaultSponsor,
      referralId: sponsor.referralId,
      telegramUsername: sponsor.telegramUsername,
      canonicalCode: sponsor.telegramUsername || sponsor.referralCode || null,
    }));
    return;
  }

  const defaultSponsor = await resolveDefaultSponsor(db);
  if (!defaultSponsor) {
    res.json(ResolveReferralSponsorResponse.parse({
      found: false,
      isDefaultSponsor: false,
      referralId: null,
      telegramUsername: null,
      canonicalCode: null,
    }));
    return;
  }
  res.json(ResolveReferralSponsorResponse.parse({
    found: true,
    isDefaultSponsor: true,
    referralId: defaultSponsor.referralId,
    telegramUsername: defaultSponsor.telegramUsername,
    canonicalCode: defaultSponsor.telegramUsername || defaultSponsor.referralCode || null,
  }));
});

router.get("/account/referrals", async (req, res): Promise<void> => {
  const account = await requireCompletedOnboarding(req);
  const link = await db.transaction((tx) => ensureReferralLink(tx, account.clerkUserId));

  const [selfTelegram] = await db.select({
    telegramUsername: userTelegramOnboarding.telegramUsername,
  }).from(userTelegramOnboarding)
    .where(eq(userTelegramOnboarding.clerkUserId, account.clerkUserId))
    .limit(1);

  const telegramUsername = normalizeTelegramHandle(selfTelegram?.telegramUsername) || null;
  const referralHandle = telegramUsername;
  const referralId = formatReferralId(telegramUsername, link.code);

  const [sponsorRel] = await db.select({
    referrerUserId: referralRelationships.referrerUserId,
  }).from(referralRelationships)
    .where(eq(referralRelationships.referredUserId, account.clerkUserId))
    .limit(1);

  let sponsor: { referralId: string; telegramUsername: string | null; isDefaultSponsor: boolean } | null = null;
  if (sponsorRel) {
    const [sponsorLink] = await db.select({ code: referralLinks.code })
      .from(referralLinks)
      .where(eq(referralLinks.ownerUserId, sponsorRel.referrerUserId))
      .limit(1);
    const [sponsorTg] = await db.select({ telegramUsername: userTelegramOnboarding.telegramUsername })
      .from(userTelegramOnboarding)
      .where(eq(userTelegramOnboarding.clerkUserId, sponsorRel.referrerUserId))
      .limit(1);
    const [settings] = await db.select({
      defaultSponsorUserId: telegramOnboardingSettings.defaultSponsorUserId,
      companyTelegramHandle: telegramOnboardingSettings.companyTelegramHandle,
    }).from(telegramOnboardingSettings)
      .where(eq(telegramOnboardingSettings.id, "primary"))
      .limit(1);

    const isDefaultSponsor = settings?.defaultSponsorUserId === sponsorRel.referrerUserId;
    const sponsorHandle = normalizeTelegramHandle(sponsorTg?.telegramUsername)
      || (isDefaultSponsor ? normalizeTelegramHandle(settings?.companyTelegramHandle) : "")
      || null;
    sponsor = {
      referralId: sponsorHandle ? `@${sponsorHandle}` : (sponsorLink?.code ?? "Assigned Sponsor"),
      telegramUsername: sponsorHandle,
      isDefaultSponsor,
    };
  }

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
  const directReferrals = levelCounts.get(1) ?? 0;

  const membersResult = await db.execute(sql<{
    member_code: string;
    telegram_username: string | null;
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
    SELECT
      links.code AS member_code,
      tg.telegram_username AS telegram_username,
      referral_tree.level,
      referral_tree.created_at AS joined_at
    FROM referral_tree
    JOIN referral_links AS links ON links.owner_user_id = referral_tree.referred_user_id
    LEFT JOIN user_telegram_onboarding AS tg ON tg.clerk_user_id = referral_tree.referred_user_id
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
    referralId,
    referralHandle,
    telegramUsername,
    directReferrals,
    sponsor,
    totalReferrals,
    levels,
    members: membersResult.rows.map((row) => ({
      memberCode: String(row.member_code),
      telegramUsername: typeof row.telegram_username === "string"
        ? normalizeTelegramHandle(row.telegram_username) || null
        : null,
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
