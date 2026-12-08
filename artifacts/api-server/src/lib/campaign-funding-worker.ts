import { and, eq, inArray, isNotNull } from "drizzle-orm";
import {
  adminActivity,
  appUsers,
  campaignClaimAttempts,
  campaignClaimTaskItems,
  campaignFundingMonitor,
  campaignReferralRewards,
  campaignTaskCompletions,
  db,
  inAppNotifications,
  projectCampaigns,
  projects,
} from "@workspace/db";
import {
  calculateCampaignFunding,
  classifyCampaignFundingBalance,
  getCampaignFundingAlertTransition,
  tokenAmountDifference,
} from "./campaign-funding";
import { BlockchainAdapterUnavailable, getBlockchainNetwork, requireBlockchainAdapter } from "./blockchain";
import { publishedCampaignTasks, sumTokenAmounts } from "./campaign-tasks";
import { recordCommunityActivity } from "./community-activity";
import { logger } from "./logger";

const MONITOR_INTERVAL_MS = 5 * 60 * 1000;
const TOKEN_AMOUNT_PATTERN = /^\d+(?:\.\d{1,18})?$/;

type FundingStatus = "not_configured" | "connected" | "low" | "exhausted" | "read_failed";
type GasFundingStatus = "not_applicable" | "unknown" | "sufficient" | "required";

function validAmount(value: unknown): value is string {
  return typeof value === "string" && TOKEN_AMOUNT_PATTERN.test(value);
}

function fundingMessage(status: "low" | "exhausted", campaignName: string, tokenSymbol: string): string {
  if (status === "exhausted") {
    return `${campaignName} has no remaining distribution balance in ${tokenSymbol}. It has been automatically disabled and moved to Completed Campaigns. Add funding and ask Admin to review it before it is enabled again.`;
  }
  return `Campaign Balance Low — ${campaignName} may be disabled because its remaining balance cannot fund one fully eligible participant. Please add more tokens.`;
}

async function getAdminRecipients(): Promise<string[]> {
  const admins = await db.select({ clerkUserId: appUsers.clerkUserId }).from(appUsers)
    .where(and(
      inArray(appUsers.role, ["admin", "super_admin"]),
      eq(appUsers.status, "active"),
    ));
  return admins.map((item) => item.clerkUserId);
}

async function monitorCampaign(
  campaign: typeof projectCampaigns.$inferSelect,
  tokenContractAddress: string | null,
  adminRecipients: string[],
): Promise<void> {
  if (!campaign.publishedSnapshot) return;
  const published = campaign.publishedSnapshot;
  const tasks = publishedCampaignTasks(campaign.publishedSnapshot);
  const campaignName = typeof published.name === "string" ? published.name : campaign.name;
  const networkName = typeof published.network === "string" ? published.network : campaign.network;
  const campaignAddress = typeof published.campaignContractAddress === "string"
    ? published.campaignContractAddress.trim() || null
    : campaign.campaignContractAddress?.trim() || null;
  const tokenSymbol = typeof published.tokenSymbol === "string" ? published.tokenSymbol : campaign.tokenSymbol;
  const gasPayer = published.gasPayer === "user" ? "user" : campaign.gasPayer;
  const snapshotReferralAmount = published.referralRewardAmount;
  const referralRewardAmount = validAmount(snapshotReferralAmount)
    ? snapshotReferralAmount
    : campaign.referralRewardAmount;
  const tokenAddress = tokenContractAddress?.trim() || "";

  const [completionRows, claimRows, referralRows, previousRows] = await Promise.all([
    db.select({ taskId: campaignTaskCompletions.taskId })
      .from(campaignTaskCompletions)
      .where(and(
        eq(campaignTaskCompletions.campaignId, campaign.id),
        eq(campaignTaskCompletions.verificationStatus, "verified"),
      )),
    db.select({
      rewardAmount: campaignClaimTaskItems.rewardAmount,
      itemStatus: campaignClaimTaskItems.status,
      attemptStatus: campaignClaimAttempts.status,
    })
      .from(campaignClaimTaskItems)
      .innerJoin(campaignClaimAttempts, eq(campaignClaimTaskItems.attemptId, campaignClaimAttempts.id))
      .where(eq(campaignClaimAttempts.campaignId, campaign.id)),
    db.select({
      rewardAmount: campaignReferralRewards.rewardAmount,
      status: campaignReferralRewards.status,
    })
      .from(campaignReferralRewards)
      .innerJoin(campaignTaskCompletions, eq(campaignTaskCompletions.id, campaignReferralRewards.sourceCompletionId))
      .where(and(
        eq(campaignReferralRewards.campaignId, campaign.id),
        eq(campaignTaskCompletions.verificationStatus, "verified"),
      )),
    db.select().from(campaignFundingMonitor)
      .where(eq(campaignFundingMonitor.campaignId, campaign.id))
      .limit(1),
  ]);

  const rewardByTask = new Map(tasks.map((task) => [task.id, task.rewardAmount]));
  const totalAllocatedTaskRewards = sumTokenAmounts(
    completionRows.flatMap((completion) => {
      const reward = rewardByTask.get(completion.taskId);
      return reward === undefined ? [] : [reward];
    }),
  );
  const allocatedReferralRewards = sumTokenAmounts(referralRows.map((item) => item.rewardAmount));
  let totalAllocatedTokens = sumTokenAmounts([totalAllocatedTaskRewards, allocatedReferralRewards]);
  let totalDistributedTokens = sumTokenAmounts(claimRows
    .filter((item) => item.itemStatus === "claimed" && item.attemptStatus === "verified")
    .map((item) => item.rewardAmount));
  const reservedTaskRewards = claimRows
    .filter((item) => item.itemStatus === "reserved")
    .map((item) => item.rewardAmount);
  const accruedReferralLiabilities = referralRows
    .filter((item) => item.status === "accrued")
    .map((item) => item.rewardAmount);
  const previous = previousRows[0];

  let currentContractTokenBalance: string | null = null;
  let totalDepositedTokens: string | null = null;
  let verifiedDepositAmount: string | null = null;
  let balanceStatus: FundingStatus = "not_configured";
  let gasFundingStatus: GasFundingStatus = gasPayer === "project_owner" ? "unknown" : "not_applicable";
  let lastCheckedAt: Date | null = null;
  let chainReadSucceeded = false;
  let monitorError: "adapter_missing" | "read_failed" | null = null;

  if (campaignAddress && tokenAddress) {
    const network = getBlockchainNetwork(networkName);
    if (network) {
      try {
        const adapter = requireBlockchainAdapter(network.id);
        const balance = await adapter.readTokenBalance(tokenAddress, campaignAddress);
        if (!validAmount(balance)) throw new Error("The network adapter returned an invalid token balance.");
        currentContractTokenBalance = balance;
        chainReadSucceeded = true;
        lastCheckedAt = new Date();
        if (adapter.readCampaignFundingMetrics) {
          try {
            const chainMetrics = await adapter.readCampaignFundingMetrics({
              campaignContractAddress: campaignAddress,
              tokenContractAddress: tokenAddress,
            });
            if (chainMetrics.totalDepositedTokens !== null && validAmount(chainMetrics.totalDepositedTokens)) {
              totalDepositedTokens = chainMetrics.totalDepositedTokens;
              if (previous?.totalDepositedTokens && validAmount(previous.totalDepositedTokens)) {
                verifiedDepositAmount = tokenAmountDifference(chainMetrics.totalDepositedTokens, previous.totalDepositedTokens);
              }
            }
            if (chainMetrics.totalAllocatedTokens !== null && validAmount(chainMetrics.totalAllocatedTokens)) {
              totalAllocatedTokens = chainMetrics.totalAllocatedTokens;
            }
            if (chainMetrics.totalDistributedTokens !== null && validAmount(chainMetrics.totalDistributedTokens)) {
              totalDistributedTokens = chainMetrics.totalDistributedTokens;
            }
            if (gasPayer === "project_owner"
              && ["sufficient", "required", "unknown"].includes(chainMetrics.gasFundingStatus)) {
              gasFundingStatus = chainMetrics.gasFundingStatus;
            }
          } catch (error) {
            logger.warn({ campaignId: campaign.id }, "Optional campaign deposit, distribution, and gas metrics could not be read");
          }
        }
      } catch (error) {
        monitorError = error instanceof BlockchainAdapterUnavailable ? "adapter_missing" : "read_failed";
        if (monitorError === "read_failed") {
          logger.warn({ campaignId: campaign.id, networkId: network.id }, "Campaign funding balance read failed");
        }
      }
    }
  }

  const calculated = calculateCampaignFunding({
    tasks,
    referralRewardAmount,
    reservedTaskRewards,
    accruedReferralLiabilities,
    currentContractTokenBalance,
  });
  if (chainReadSucceeded) {
    balanceStatus = classifyCampaignFundingBalance({
      currentContractTokenBalance,
      remainingTokenBalance: calculated.remainingTokenBalance,
      totalFundingRequiredPerParticipant: calculated.totalFundingRequiredPerParticipant,
    });
  } else if (monitorError === "read_failed") {
    balanceStatus = "read_failed";
  }

  const timestamp = new Date();
  const alertTransition = getCampaignFundingAlertTransition({
    balanceStatus,
    previousBalanceAlert: (previous?.lastAlertBalanceStatus ?? "none") as "none" | "low" | "exhausted",
    gasFundingStatus,
    previousGasAlertActive: previous?.gasAlertActive ?? false,
  });
  const newAlertState = alertTransition.balanceAlertStatus;
  const gasAlertActive = alertTransition.gasAlertActive;
  const shouldAlertBalance = alertTransition.shouldAlertBalance;
  const shouldAlertGas = alertTransition.shouldAlertGas;
  const completedAt = previous?.completedAt
    ?? (balanceStatus === "exhausted" ? timestamp : null);

  await db.transaction(async (tx) => {
    await tx.insert(campaignFundingMonitor).values({
      campaignId: campaign.id,
      totalDepositedTokens,
      totalAllocatedTokens,
      totalDistributedTokens,
      currentContractTokenBalance,
      reservedTokenBalance: calculated.reservedTokenBalance,
      remainingTokenBalance: calculated.remainingTokenBalance,
      estimatedRemainingParticipants: calculated.totalPossibleEligibleUsers,
      balanceStatus,
      gasFundingStatus,
      lastAlertBalanceStatus: newAlertState,
      gasAlertActive,
      lastCheckedAt,
      completedAt,
      updatedAt: timestamp,
    }).onConflictDoUpdate({
      target: campaignFundingMonitor.campaignId,
      set: {
        totalDepositedTokens,
        totalAllocatedTokens,
        totalDistributedTokens,
        currentContractTokenBalance,
        reservedTokenBalance: calculated.reservedTokenBalance,
        remainingTokenBalance: calculated.remainingTokenBalance,
        estimatedRemainingParticipants: calculated.totalPossibleEligibleUsers,
        balanceStatus,
        gasFundingStatus,
        lastAlertBalanceStatus: newAlertState,
        gasAlertActive,
        lastCheckedAt,
        completedAt,
        updatedAt: timestamp,
      },
    });

    if (verifiedDepositAmount) {
      await recordCommunityActivity(tx, {
        actorUserId: null,
        countryName: null,
        eventType: "deposit_verified",
        campaignId: campaign.id,
        campaignName,
        tokenSymbol,
        amount: verifiedDepositAmount,
      });
    }

    if (balanceStatus === "exhausted" && campaign.isEnabled) {
      await tx.update(projectCampaigns)
        .set({ isEnabled: false, updatedAt: timestamp })
        .where(and(
          eq(projectCampaigns.id, campaign.id),
          eq(projectCampaigns.isEnabled, true),
        ));
      await tx.insert(adminActivity).values({
        actorUserId: null,
        action: "campaign_funding_exhausted",
        targetId: campaign.id,
      });
    } else if (shouldAlertBalance) {
      await tx.insert(adminActivity).values({
        actorUserId: null,
        action: "campaign_funding_balance_low",
        targetId: campaign.id,
      });
    }

    if (shouldAlertGas) {
      await tx.insert(adminActivity).values({
        actorUserId: null,
        action: "campaign_gas_funding_required",
        targetId: campaign.id,
      });
    }

    if (shouldAlertBalance || shouldAlertGas) {
      const recipients = Array.from(new Set([campaign.ownerUserId, ...adminRecipients]));
      const tokenSymbol = campaign.tokenSymbol;
      const notices = recipients.map((clerkUserId) => ({
        clerkUserId,
        subject: shouldAlertGas && !shouldAlertBalance
          ? "Additional campaign gas funding required"
          : balanceStatus === "exhausted"
              ? "Campaign funding exhausted"
            : "Campaign balance low",
        body: [
          shouldAlertBalance ? fundingMessage(balanceStatus as "low" | "exhausted", campaignName, tokenSymbol) : null,
          shouldAlertGas ? `The campaign is configured for owner-paid gas, and its network adapter reports that additional gas fee funding is required.` : null,
        ].filter(Boolean).join(" "),
        kind: "service" as const,
      }));
      await tx.insert(inAppNotifications).values(notices);
    }
  });
}

async function refreshFundingSnapshots(): Promise<void> {
  const campaigns = await db.select().from(projectCampaigns)
    .where(isNotNull(projectCampaigns.publishedSnapshot));
  const adminRecipients = await getAdminRecipients();

  for (const campaign of campaigns) {
    const [previous] = await db.select({
      completedAt: campaignFundingMonitor.completedAt,
    }).from(campaignFundingMonitor)
      .where(eq(campaignFundingMonitor.campaignId, campaign.id))
      .limit(1);
    if (!campaign.isEnabled && !previous?.completedAt) continue;

    let tokenContractAddress: string | null = null;
    if (campaign.projectId) {
      const [project] = await db.select({
        tokenContractAddress: projects.tokenContractAddress,
        publishedSnapshot: projects.publishedSnapshot,
      })
        .from(projects)
        .where(eq(projects.id, campaign.projectId))
        .limit(1);
      const publishedTokenContract = project?.publishedSnapshot?.tokenContractAddress;
      tokenContractAddress = typeof publishedTokenContract === "string"
        ? publishedTokenContract
        : project?.tokenContractAddress ?? null;
    }
    try {
      await monitorCampaign(campaign, tokenContractAddress, adminRecipients);
    } catch (error) {
      logger.error({ campaignId: campaign.id }, "Campaign funding monitor iteration failed");
    }
  }
}

export function startCampaignFundingMonitor(): () => void {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let running = false;

  const schedule = () => {
    if (stopped) return;
    timer = setTimeout(async () => {
      if (!running) {
        running = true;
        try {
          await refreshFundingSnapshots();
        } catch {
          logger.error("Campaign funding monitor encountered an internal error");
        } finally {
          running = false;
        }
      }
      schedule();
    }, MONITOR_INTERVAL_MS);
    timer.unref();
  };

  void refreshFundingSnapshots()
    .catch(() => logger.error("Initial campaign funding monitor run failed"))
    .finally(schedule);

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}

export async function runCampaignFundingMonitorOnceForTests(): Promise<void> {
  await refreshFundingSnapshots();
}
