import { Router, type IRouter } from "express";
import { and, eq, inArray } from "drizzle-orm";
import {
  CompleteCampaignTaskParams,
  CompleteCampaignTaskResponse,
  GetCampaignClaimStatusParams,
  GetCampaignClaimStatusResponse,
  GetCampaignTaskProgressParams,
  GetCampaignTaskProgressResponse,
} from "@workspace/api-zod";
import {
  campaignClaimAttempts,
  campaignClaimTaskItems,
  campaignTaskCompletions,
  db,
  officialCampaignSettings,
  projectCampaigns,
  projects,
  userWallets,
} from "@workspace/db";
import { requireAccount } from "../../lib/authz";
import { buildUserTaskProgress, publishedCampaignTasks } from "../../lib/campaign-tasks";
import {
  buildCampaignClaimSummary,
  CAMPAIGN_CLAIM_MAX_ATTEMPTS,
  summarizeClaimAttempts,
} from "../../lib/campaign-claims";
import { getBlockchainNetwork } from "../../lib/blockchain";
import { walletAddressIdentity } from "../../lib/wallet-address";
import {
  accrueReferralRewardsForTaskCompletion,
  isPositiveReferralRewardAmount,
} from "../../lib/referral-rewards";
import { recordCommunityActivity } from "../../lib/community-activity";
import { HttpError } from "../../middlewares/errors";

const router: IRouter = Router();

async function visibleCampaign(campaignId: string) {
  const [campaign] = await db.select().from(projectCampaigns).where(and(
    eq(projectCampaigns.id, campaignId),
    eq(projectCampaigns.isEnabled, true),
    eq(projectCampaigns.isLocked, false),
  )).limit(1);
  if (!campaign?.publishedSnapshot) {
    throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "This approved campaign is no longer available.");
  }

  if (campaign.isOfficial) {
    const [settings] = await db.select({ campaignId: officialCampaignSettings.campaignId })
      .from(officialCampaignSettings)
      .where(eq(officialCampaignSettings.id, "primary"))
      .limit(1);
    if (settings?.campaignId !== campaign.id) {
      throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "This approved campaign is no longer available.");
    }
    return campaign;
  }
  if (!campaign.projectId) {
    throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "This approved campaign is no longer available.");
  }

  const [project] = await db.select().from(projects).where(and(
    eq(projects.id, campaign.projectId),
    eq(projects.isEnabled, true),
    eq(projects.isLocked, false),
  )).limit(1);
  if (!project?.publishedSnapshot) {
    throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "This approved campaign is no longer available.");
  }
  return campaign;
}

router.get("/project-desk/campaigns/:campaignId/claim-status", async (req, res): Promise<void> => {
  const account = await requireAccount(req);
  const params = GetCampaignClaimStatusParams.safeParse(req.params);
  if (!params.success) {
    throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "This approved campaign is no longer available.");
  }

  const campaign = await visibleCampaign(params.data.campaignId);
  const snapshot = campaign.publishedSnapshot as Record<string, unknown>;
  const networkValue = typeof snapshot.network === "string" ? snapshot.network : campaign.network;
  const network = getBlockchainNetwork(networkValue);
  if (!network) {
    throw new HttpError(503, "CAMPAIGN_NETWORK_UNAVAILABLE", "The campaign network is not in the supported network registry.");
  }
  const tokenSymbol = typeof snapshot.tokenSymbol === "string" ? snapshot.tokenSymbol : campaign.tokenSymbol;
  const gasPayer = snapshot.gasPayer === "user" ? "user" : "project_owner";
  const contractAddress = typeof snapshot.campaignContractAddress === "string" ? snapshot.campaignContractAddress.trim() : "";
  const tasks = publishedCampaignTasks(snapshot);
  const completions = await db.select().from(campaignTaskCompletions).where(and(
    eq(campaignTaskCompletions.campaignId, campaign.id),
    eq(campaignTaskCompletions.userClerkId, account.clerkUserId),
  ));
  const completionIds = completions.map((completion) => completion.id);
  const allocations = completionIds.length
    ? await db.select().from(campaignClaimTaskItems)
      .where(inArray(campaignClaimTaskItems.completionId, completionIds))
    : [];
  const claimSummary = buildCampaignClaimSummary(tasks, completions, allocations);

  const [wallet] = await db.select().from(userWallets).where(and(
    eq(userWallets.clerkUserId, account.clerkUserId),
    eq(userWallets.networkId, network.id),
  )).limit(1);
  const walletIdentity = wallet ? walletAddressIdentity(network.id, wallet.address) : null;
  const walletAttempts = walletIdentity
    ? await db.select({ attemptNumber: campaignClaimAttempts.attemptNumber }).from(campaignClaimAttempts).where(and(
      eq(campaignClaimAttempts.campaignId, campaign.id),
      eq(campaignClaimAttempts.networkId, network.id),
      eq(campaignClaimAttempts.walletIdentity, walletIdentity),
    ))
    : [];
  const attempts = wallet
    ? await db.select().from(campaignClaimAttempts).where(and(
      eq(campaignClaimAttempts.campaignId, campaign.id),
      eq(campaignClaimAttempts.clerkUserId, account.clerkUserId),
      eq(campaignClaimAttempts.networkId, network.id),
      eq(campaignClaimAttempts.walletIdentity, walletIdentity!),
    )).orderBy(campaignClaimAttempts.createdAt)
    : [];
  const attemptSummary = summarizeClaimAttempts(walletAttempts.map((attempt) => attempt.attemptNumber));
  const contractConfigured = Boolean(contractAddress);

  let blockReasonCode:
    | "wallet_required"
    | "no_eligible_rewards"
    | "attempt_limit_reached"
    | "contract_not_configured"
    | "blockchain_integration_required";
  let blockReason: string;
  if (!wallet) {
    blockReasonCode = "wallet_required";
    blockReason = `Connect the ${network.name} wallet to prepare a claim.`;
  } else if (claimSummary.eligibleCount === 0) {
    blockReasonCode = "no_eligible_rewards";
    blockReason = "Complete an eligible campaign task before claiming rewards.";
  } else if (attemptSummary.attemptsRemaining === 0) {
    blockReasonCode = "attempt_limit_reached";
    blockReason = "This wallet has used both claim attempts for this campaign.";
  } else if (!contractConfigured) {
    blockReasonCode = "contract_not_configured";
    blockReason = "A campaign contract has not been attached. No claim was submitted and no attempt was used.";
  } else {
    blockReasonCode = "blockchain_integration_required";
    blockReason = "Transaction submission and on-chain verification are not configured for this network. No claim was submitted and no attempt was used.";
  }

  const gasFeeDisplay = gasPayer === "user"
    ? "The user pays the network fee. Its exact estimate must come from the wallet before transaction approval."
    : "The project owner pays the network fee. Contract gas funding must be verified before claims are enabled.";
  res.json(GetCampaignClaimStatusResponse.parse({
    campaignId: campaign.id,
    networkId: network.id,
    network: network.name,
    tokenSymbol,
    gasPayer,
    walletAddress: wallet?.address ?? null,
    tasks: claimSummary.tasks.map((task) => ({
      taskId: task.taskId,
      taskName: task.taskName,
      rewardAmount: task.rewardAmount,
      completedAt: task.completedAt?.toISOString() ?? null,
      status: task.status,
    })),
    completedCount: claimSummary.completedCount,
    completedReward: claimSummary.completedReward,
    eligibleCount: claimSummary.eligibleCount,
    eligibleReward: claimSummary.eligibleReward,
    processingReward: claimSummary.processingReward,
    claimedCount: claimSummary.claimedCount,
    claimedReward: claimSummary.claimedReward,
    maxAttempts: CAMPAIGN_CLAIM_MAX_ATTEMPTS,
    attemptsUsed: attemptSummary.attemptsUsed,
    attemptsRemaining: attemptSummary.attemptsRemaining,
    attempts: attempts.map((attempt) => ({
      id: attempt.id,
      attemptNumber: attempt.attemptNumber,
      status: attempt.status,
      transactionHash: attempt.transactionHash,
      rewardAmount: attempt.rewardAmount,
      createdAt: attempt.createdAt.toISOString(),
      verifiedAt: attempt.verifiedAt?.toISOString() ?? null,
    })),
    contractConfigured,
    transactionReady: false,
    blockReasonCode,
    blockReason,
    gasFeeDisplay,
  }));
});

router.get("/project-desk/campaigns/:campaignId/task-progress", async (req, res): Promise<void> => {
  const account = await requireAccount(req);
  const params = GetCampaignTaskProgressParams.safeParse(req.params);
  if (!params.success) {
    throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "This approved campaign is no longer available.");
  }
  const campaign = await visibleCampaign(params.data.campaignId);
  const snapshot = campaign.publishedSnapshot as Record<string, unknown>;
  const tasks = publishedCampaignTasks(snapshot);
  const records = await db.select().from(campaignTaskCompletions).where(and(
    eq(campaignTaskCompletions.campaignId, campaign.id),
    eq(campaignTaskCompletions.userClerkId, account.clerkUserId),
  ));
  const progress = buildUserTaskProgress(campaign.id, account.clerkUserId, tasks, records);

  res.json(GetCampaignTaskProgressResponse.parse({
    campaignId: campaign.id,
    tasks: progress.tasks.map((task) => ({
      taskId: task.taskId,
      completedAt: task.completedAt?.toISOString() ?? null,
    })),
    completedCount: progress.completedCount,
    earnedReward: progress.earnedReward,
    tokenSymbol: campaign.tokenSymbol,
  }));
});

router.post("/project-desk/campaigns/:campaignId/tasks/:taskId/completion", async (req, res): Promise<void> => {
  const account = await requireAccount(req);
  const params = CompleteCampaignTaskParams.safeParse(req.params);
  if (!params.success) {
    throw new HttpError(404, "CAMPAIGN_TASK_NOT_FOUND", "This campaign task is no longer available.");
  }
  const campaign = await visibleCampaign(params.data.campaignId);
  const snapshot = campaign.publishedSnapshot as Record<string, unknown>;
  const task = publishedCampaignTasks(snapshot).find((candidate) => candidate.id === params.data.taskId);
  if (!task) {
    throw new HttpError(404, "CAMPAIGN_TASK_NOT_FOUND", "This campaign task is no longer available.");
  }

  const now = new Date();
  if (now < campaign.startsAt || now >= campaign.endsAt) {
    throw new HttpError(409, "CAMPAIGN_NOT_ACTIVE", "This campaign is not currently accepting task completions.");
  }

  const saved = await db.transaction(async (tx) => {
    const [inserted] = await tx.insert(campaignTaskCompletions).values({
      campaignId: campaign.id,
      userClerkId: account.clerkUserId,
      taskId: task.id,
    }).onConflictDoNothing().returning();
    if (!inserted) {
      const [completed] = await tx.select().from(campaignTaskCompletions).where(and(
        eq(campaignTaskCompletions.campaignId, campaign.id),
        eq(campaignTaskCompletions.userClerkId, account.clerkUserId),
        eq(campaignTaskCompletions.taskId, task.id),
      )).limit(1);
      return completed ? { completion: completed, newlyCompleted: false } : null;
    }
    const snapshotReferralAmount = (snapshot as Record<string, unknown>).referralRewardAmount;
    const referralRewardAmount = typeof snapshotReferralAmount === "string"
      ? snapshotReferralAmount
      : campaign.referralRewardAmount;
    const campaignName = typeof snapshot.name === "string" ? snapshot.name : campaign.name;
    const tokenSymbol = typeof snapshot.tokenSymbol === "string" ? snapshot.tokenSymbol : campaign.tokenSymbol;
    await recordCommunityActivity(tx, {
      actorUserId: account.clerkUserId,
      countryName: account.countryName,
      countryCode: account.countryCode,
      eventType: "task_completed",
      campaignId: campaign.id,
      campaignName,
      tokenSymbol,
      amount: task.rewardAmount,
    });
    let referralRewardAccrued = false;
    if (isPositiveReferralRewardAmount(task.rewardAmount) && isPositiveReferralRewardAmount(referralRewardAmount)) {
      referralRewardAccrued = await accrueReferralRewardsForTaskCompletion(tx, {
        campaignId: campaign.id,
        referredUserId: account.clerkUserId,
        sourceCompletionId: inserted.id,
        referralRewardAmount,
        tokenSymbol,
      });
    }
    if (referralRewardAccrued) {
      await recordCommunityActivity(tx, {
        actorUserId: account.clerkUserId,
        countryName: account.countryName,
        countryCode: account.countryCode,
        eventType: "referral_reward_accrued",
        campaignId: campaign.id,
        campaignName,
        tokenSymbol,
        amount: null,
      });
    }
    return { completion: inserted, newlyCompleted: true };
  });
  if (!saved) {
    throw new HttpError(500, "CAMPAIGN_TASK_SAVE_FAILED", "Task progress could not be saved. Try again.");
  }
  res.json(CompleteCampaignTaskResponse.parse({
    campaignId: campaign.id,
    taskId: task.id,
    completedAt: saved.completion.completedAt.toISOString(),
    rewardAmount: task.rewardAmount,
    tokenSymbol: campaign.tokenSymbol,
    newlyCompleted: saved.newlyCompleted,
  }));
});

export default router;
