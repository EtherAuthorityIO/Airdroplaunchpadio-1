import { Router, type IRouter } from "express";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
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
  communityVotingCampaigns,
  db,
  officialCampaignSettings,
  projectCampaigns,
  projects,
  userWallets,
} from "@workspace/db";
import { requireCompletedOnboarding } from "../../lib/telegram-onboarding";
import { buildUserTaskProgress, publishedCampaignTasks } from "../../lib/campaign-tasks";
import {
  buildCampaignClaimSummary,
  CAMPAIGN_CLAIM_MAX_ATTEMPTS,
  summarizeClaimAttempts,
} from "../../lib/campaign-claims";
import { getBlockchainNetwork } from "../../lib/blockchain";
import { walletAddressIdentity } from "../../lib/wallet-address";
import { HttpError } from "../../middlewares/errors";
import { publicProjectCondition } from "../../lib/project-visibility";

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
    publicProjectCondition(),
  )).limit(1);
  if (!project) {
    throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "This approved campaign is no longer available.");
  }
  const [voting] = await db.select({
    finalizedAt: communityVotingCampaigns.finalizedAt,
    finalResult: communityVotingCampaigns.finalResult,
  }).from(communityVotingCampaigns)
    .where(and(
      eq(communityVotingCampaigns.projectId, project.id),
      isNotNull(communityVotingCampaigns.contractConfigTxHash),
    ))
    .limit(1);
  if (voting && (!voting.finalizedAt || voting.finalResult !== "approved")) {
    throw new HttpError(404, "CAMPAIGN_NOT_AVAILABLE_DURING_VOTING", "Normal task participation is unavailable until Community E-Voting is finalized as approved.");
  }
  return campaign;
}

router.get("/project-desk/campaigns/:campaignId/claim-status", async (req, res): Promise<void> => {
  const account = await requireCompletedOnboarding(req);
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
    ? "You will sign the claim with your own wallet and pay the network fee. Show the live wallet estimate before approval."
    : "This legacy campaign uses owner-sponsored gas, which is not enabled. Claims remain unavailable until its gas payer is updated.";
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
      actionOpenedAt: task.actionOpenedAt?.toISOString() ?? null,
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
  const account = await requireCompletedOnboarding(req);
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
      actionOpenedAt: task.actionOpenedAt?.toISOString() ?? null,
    })),
    completedCount: progress.completedCount,
    earnedReward: progress.earnedReward,
    tokenSymbol: campaign.tokenSymbol,
  }));
});

router.post("/project-desk/campaigns/:campaignId/tasks/:taskId/completion", async (req, res): Promise<void> => {
  const account = await requireCompletedOnboarding(req);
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
      verificationStatus: "unverified",
    }).onConflictDoNothing().returning();
    if (!inserted) {
      const [completed] = await tx.select().from(campaignTaskCompletions).where(and(
        eq(campaignTaskCompletions.campaignId, campaign.id),
        eq(campaignTaskCompletions.userClerkId, account.clerkUserId),
        eq(campaignTaskCompletions.taskId, task.id),
      )).limit(1);
      return completed ? { completion: completed, newlyRecorded: false } : null;
    }
    return { completion: inserted, newlyRecorded: true };
  });
  if (!saved) {
    throw new HttpError(500, "CAMPAIGN_TASK_SAVE_FAILED", "Task progress could not be saved. Try again.");
  }
  res.json(CompleteCampaignTaskResponse.parse({
    campaignId: campaign.id,
    taskId: task.id,
    recordedAt: saved.completion.completedAt.toISOString(),
    verificationStatus: saved.completion.verificationStatus,
    newlyRecorded: saved.newlyRecorded,
  }));
});

export default router;
