import { Router, type IRouter } from "express";
import { getAddress, isAddress } from "viem";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  ActivateAdminCommunityVotingCampaignBody,
  ActivateAdminCommunityVotingCampaignParams,
  ActivateAdminCommunityVotingCampaignResponse,
  GetAdminCommunityVotingSettingsResponse,
  ListAdminCommunityVotingCampaignsResponse,
  ResolveAdminCommunityVotingWorkItemParams,
  ResolveAdminCommunityVotingWorkItemBody,
  ResolveAdminCommunityVotingWorkItemResponse,
  ReviewCommunityVotingCampaignBody,
  ReviewCommunityVotingCampaignParams,
  ReviewCommunityVotingCampaignResponse,
  UpdateAdminCommunityVotingCampaignBody,
  UpdateAdminCommunityVotingCampaignParams,
  UpdateAdminCommunityVotingCampaignResponse,
  UpdateAdminCommunityVotingSettingsBody,
  UpdateAdminCommunityVotingSettingsResponse,
} from "@workspace/api-zod";
import {
  communityVotingAuditLogs,
  communityVotingAdminWorkItems,
  communityVotingCampaigns,
  communityVotingGasAccounts,
  communityVotingGasTransactions,
  communityVotingSettings,
  communityVotingVotes,
  db,
  projects,
} from "@workspace/db";
import { COMMUNITY_VOTING_REWARD_PAYOUTS_SUPPORTED } from "@workspace/community-voting-contract";
import { requireAdmin } from "../../lib/authz";
import { getCampaignRecommendation, getCommunityVotingVoteCounts, indexFinalizedCommunityVotingVotes } from "../../lib/community-voting-data";
import {
  ensureCommunityVotingSettings,
  getCommunityVotingReadiness,
  requireCommunityVotingConfiguration,
  verifyCommunityVotingActivation,
} from "../../lib/community-voting-chain";
import { HttpError } from "../../middlewares/errors";
import { inspectCommunityVotingFunding, readVerifiedCampaignRewardRemainder } from "../../lib/community-voting-rewards";

const router: IRouter = Router();

async function gasAccountResponse(input: {
  campaignId: string;
  rewardTokenAddress: string | null;
  rewardAllocation: string;
  rewardPerVote: string;
  contractConfigured: boolean;
  rewardAllocationRaw: string | null;
  rewardPerVoteRaw: string | null;
  finalizedAt: Date | null;
}) {
  const [account] = await db.select().from(communityVotingGasAccounts)
    .where(eq(communityVotingGasAccounts.campaignId, input.campaignId))
    .limit(1);
  if (!account) return null;
  const funding = await inspectCommunityVotingFunding({
    rewardTokenAddress: input.rewardTokenAddress,
    fundingOwnerAddress: account.walletAddress,
    rewardAllocation: input.rewardAllocation,
    rewardPerVote: input.rewardPerVote,
  });
  const transactions = await db.select().from(communityVotingGasTransactions)
    .where(eq(communityVotingGasTransactions.campaignId, input.campaignId))
    .orderBy(desc(communityVotingGasTransactions.confirmedAt))
    .limit(50);
  const totalReceivedWei = transactions
    .filter((transaction) => transaction.kind === "top_up")
    .reduce((total, transaction) => total + BigInt(transaction.nativeAmountWei), 0n);
  const totalGasSpentWei = transactions
    .reduce((total, transaction) => total + BigInt(transaction.gasUsed ?? 0) * BigInt(transaction.effectiveGasPriceWei ?? 0), 0n);
  const remainingRewardRaw = input.contractConfigured
    ? await readVerifiedCampaignRewardRemainder({
      campaignId: input.campaignId,
      contractAddress: funding.votingContractAddress,
      rewardTokenAddress: funding.rewardTokenAddress,
      fundingOwnerAddress: account.walletAddress,
      rewardAllocationRaw: input.rewardAllocationRaw,
      rewardPerVoteRaw: input.rewardPerVoteRaw,
    })
    : null;
  return {
    walletAddress: account.walletAddress,
    balanceWei: account.balanceStatus === "read_failed" ? null : account.currentBalanceWei,
    balanceStatus: account.balanceStatus,
    lastCheckedAt: account.lastCheckedAt,
    totalReceivedWei: totalReceivedWei.toString(),
    totalGasSpentWei: totalGasSpentWei.toString(),
    ...funding,
    fundingStatus: input.contractConfigured ? "escrowed" as const : funding.fundingStatus,
    remainingRewardRaw,
    canReturnRewardRemainder: Boolean(input.finalizedAt && remainingRewardRaw && BigInt(remainingRewardRaw) > 0n),
    transactions: transactions.map((transaction) => ({
      id: transaction.id,
      kind: transaction.kind,
      transactionHash: transaction.transactionHash,
      walletAddress: transaction.walletAddress,
      nativeAmountWei: transaction.nativeAmountWei,
      tokenAmountRaw: transaction.tokenAmountRaw,
      gasUsed: transaction.gasUsed,
      effectiveGasPriceWei: transaction.effectiveGasPriceWei,
      confirmedAt: transaction.confirmedAt,
    })),
  };
}

async function adminCampaignResponse(campaignId: string) {
  const [row] = await db.select({
    campaign: communityVotingCampaigns,
    project: projects,
  }).from(communityVotingCampaigns)
    .innerJoin(projects, eq(communityVotingCampaigns.projectId, projects.id))
    .where(eq(communityVotingCampaigns.id, campaignId))
    .limit(1);
  if (!row) throw new HttpError(404, "COMMUNITY_VOTING_CAMPAIGN_NOT_FOUND", "Voting campaign not found.");
  const counts = await getCommunityVotingVoteCounts([row.campaign.id]);
  const { yesVotes, noVotes } = counts.get(row.campaign.id) ?? { yesVotes: 0, noVotes: 0 };
  const rewardedVotes = yesVotes + noVotes;
  const [closureWork] = await db.select().from(communityVotingAdminWorkItems)
    .where(eq(communityVotingAdminWorkItems.campaignId, row.campaign.id))
    .limit(1);
  const gasAccount = await gasAccountResponse({
    campaignId: row.campaign.id,
    rewardTokenAddress: row.project.publishedSnapshot?.tokenContractAddress ?? row.project.tokenContractAddress,
    rewardAllocation: row.campaign.rewardAllocation,
    rewardPerVote: row.campaign.rewardPerVote,
    contractConfigured: Boolean(row.campaign.contractConfigTxHash && row.campaign.rewardTokenAddress && row.campaign.rewardAllocationRaw),
    rewardAllocationRaw: row.campaign.rewardAllocationRaw,
    rewardPerVoteRaw: row.campaign.rewardPerVoteRaw,
    finalizedAt: row.campaign.finalizedAt,
  });
  return {
    id: row.campaign.id,
    projectId: row.project.id,
    projectName: row.project.publishedSnapshot?.name ?? row.project.name,
    projectStatus: row.project.status,
    ownerUserId: row.project.ownerUserId,
    status: row.campaign.status,
    startsAt: row.campaign.startsAt,
    endsAt: row.campaign.endsAt,
    rewardAllocation: row.campaign.rewardAllocation,
    rewardPerVote: row.campaign.rewardPerVote,
    rewardTokenSymbol: row.project.publishedSnapshot?.tokenSymbol ?? row.project.tokenSymbol,
    maxRewardedVotes: row.campaign.maxRewardedVotes,
    rewardedVotes,
    rewardPoolExhausted: row.campaign.maxRewardedVotes !== null && rewardedVotes >= row.campaign.maxRewardedVotes,
    isEnabled: row.campaign.isEnabled,
    isPubliclyVisible: row.campaign.isPubliclyVisible,
    displayOrder: row.campaign.displayOrder,
    reviewReason: row.campaign.reviewReason,
    submittedAt: row.campaign.submittedAt,
    reviewedAt: row.campaign.reviewedAt,
    yesVotes,
    noVotes,
    totalVotes: rewardedVotes,
    recommendation: getCampaignRecommendation(row.campaign, yesVotes, noVotes),
    contractCampaignCreated: Boolean(row.campaign.contractConfigTxHash && row.campaign.rewardTokenAddress && row.campaign.rewardAllocationRaw),
    finalizedAt: row.campaign.finalizedAt,
    finalResult: row.campaign.finalResult,
    closureWork: closureWork ? {
      id: closureWork.id,
      status: closureWork.status,
      closedAt: closureWork.closedAt,
      resolvedAt: closureWork.resolvedAt,
      resolutionNote: closureWork.resolutionNote,
    } : null,
    gasAccount,
    updatedAt: row.campaign.updatedAt,
  };
}

async function settingsResponse() {
  const readiness = await getCommunityVotingReadiness();
  return GetAdminCommunityVotingSettingsResponse.parse(readiness);
}

router.get("/admin/community-voting/campaigns", async (req, res): Promise<void> => {
  await requireAdmin(req);
  const readiness = await getCommunityVotingReadiness();
  if (readiness.ready) await indexFinalizedCommunityVotingVotes();

  const rows = await db.select({
    campaign: communityVotingCampaigns,
    project: projects,
  }).from(communityVotingCampaigns)
    .innerJoin(projects, eq(communityVotingCampaigns.projectId, projects.id))
    .orderBy(communityVotingCampaigns.updatedAt);
  const counts = await getCommunityVotingVoteCounts(rows.map(({ campaign }) => campaign.id));
  const closureWorkRows = rows.length
    ? await db.select().from(communityVotingAdminWorkItems)
      .where(inArray(communityVotingAdminWorkItems.campaignId, rows.map(({ campaign }) => campaign.id)))
    : [];
  const closureWorkByCampaign = new Map(closureWorkRows.map((item) => [item.campaignId, item]));
  const items = await Promise.all(rows.map(async ({ campaign, project }) => {
    const { yesVotes, noVotes } = counts.get(campaign.id) ?? { yesVotes: 0, noVotes: 0 };
    const rewardedVotes = yesVotes + noVotes;
    const closureWork = closureWorkByCampaign.get(campaign.id);
    return {
      id: campaign.id,
      projectId: project.id,
      projectName: project.publishedSnapshot?.name ?? project.name,
      projectStatus: project.status,
      ownerUserId: project.ownerUserId,
      status: campaign.status,
      startsAt: campaign.startsAt,
      endsAt: campaign.endsAt,
      rewardAllocation: campaign.rewardAllocation,
      rewardPerVote: campaign.rewardPerVote,
      rewardTokenSymbol: project.publishedSnapshot?.tokenSymbol ?? project.tokenSymbol,
      maxRewardedVotes: campaign.maxRewardedVotes,
      rewardedVotes,
      rewardPoolExhausted: campaign.maxRewardedVotes !== null && rewardedVotes >= campaign.maxRewardedVotes,
      isEnabled: campaign.isEnabled,
      isPubliclyVisible: campaign.isPubliclyVisible,
      displayOrder: campaign.displayOrder,
      reviewReason: campaign.reviewReason,
      submittedAt: campaign.submittedAt,
      reviewedAt: campaign.reviewedAt,
      yesVotes,
      noVotes,
      totalVotes: rewardedVotes,
      recommendation: getCampaignRecommendation(campaign, yesVotes, noVotes),
       contractCampaignCreated: Boolean(campaign.contractConfigTxHash && campaign.rewardTokenAddress && campaign.rewardAllocationRaw),
      finalizedAt: campaign.finalizedAt,
      finalResult: campaign.finalResult,
      closureWork: closureWork ? {
        id: closureWork.id,
        status: closureWork.status,
        closedAt: closureWork.closedAt,
        resolvedAt: closureWork.resolvedAt,
        resolutionNote: closureWork.resolutionNote,
      } : null,
       gasAccount: await gasAccountResponse({
         campaignId: campaign.id,
         rewardTokenAddress: project.publishedSnapshot?.tokenContractAddress ?? project.tokenContractAddress,
         rewardAllocation: campaign.rewardAllocation,
         rewardPerVote: campaign.rewardPerVote,
         contractConfigured: Boolean(campaign.contractConfigTxHash && campaign.rewardTokenAddress && campaign.rewardAllocationRaw),
         rewardAllocationRaw: campaign.rewardAllocationRaw,
         rewardPerVoteRaw: campaign.rewardPerVoteRaw,
         finalizedAt: campaign.finalizedAt,
       }),
      updatedAt: campaign.updatedAt,
    };
  }));
  res.json(ListAdminCommunityVotingCampaignsResponse.parse({ items }));
});

router.patch("/admin/community-voting/campaigns/:campaignId", async (req, res): Promise<void> => {
  const account = await requireAdmin(req);
  const { campaignId } = UpdateAdminCommunityVotingCampaignParams.parse(req.params);
  const body = UpdateAdminCommunityVotingCampaignBody.parse(req.body);
  const [row] = await db.select({
    campaign: communityVotingCampaigns,
    project: projects,
  }).from(communityVotingCampaigns)
    .innerJoin(projects, eq(communityVotingCampaigns.projectId, projects.id))
    .where(eq(communityVotingCampaigns.id, campaignId))
    .limit(1);
  if (!row) throw new HttpError(404, "COMMUNITY_VOTING_CAMPAIGN_NOT_FOUND", "Voting campaign not found.");
  const campaign = row.campaign;

  const nextIsEnabled = body.isEnabled ?? campaign.isEnabled;
  const nextIsPubliclyVisible = body.isPubliclyVisible ?? campaign.isPubliclyVisible;
  if (nextIsEnabled || nextIsPubliclyVisible) {
    if (campaign.status !== "approved" || !campaign.contractConfigTxHash) {
      throw new HttpError(409, "COMMUNITY_VOTING_CAMPAIGN_NOT_ACTIVATED", "Approve and verify the Testnet campaign configuration before enabling or publishing it.");
    }
    const readiness = await getCommunityVotingReadiness();
    if (!readiness.ready) {
      throw new HttpError(503, "COMMUNITY_VOTING_NOT_READY", readiness.blockReason ?? "Testnet voting is not ready.");
    }
  }

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(communityVotingCampaigns)
      .set({
        isEnabled: nextIsEnabled,
        isPubliclyVisible: nextIsPubliclyVisible,
        displayOrder: body.displayOrder ?? campaign.displayOrder,
        updatedAt: now,
      })
      .where(eq(communityVotingCampaigns.id, campaign.id));
    await tx.insert(communityVotingAuditLogs).values({
      campaignId: campaign.id,
      actorUserId: account.clerkUserId,
      action: "admin_updated_campaign",
      details: {
        isEnabled: nextIsEnabled,
        isPubliclyVisible: nextIsPubliclyVisible,
        displayOrder: body.displayOrder ?? campaign.displayOrder,
      },
    });
  });
  res.json(UpdateAdminCommunityVotingCampaignResponse.parse(await adminCampaignResponse(campaign.id)));
});

router.post("/admin/community-voting/campaigns/:campaignId/review", async (req, res): Promise<void> => {
  const account = await requireAdmin(req);
  const { campaignId } = ReviewCommunityVotingCampaignParams.parse(req.params);
  const body = ReviewCommunityVotingCampaignBody.parse(req.body);
  const [row] = await db.select({
    campaign: communityVotingCampaigns,
    project: projects,
  }).from(communityVotingCampaigns)
    .innerJoin(projects, eq(communityVotingCampaigns.projectId, projects.id))
    .where(eq(communityVotingCampaigns.id, campaignId))
    .limit(1);
  if (!row) throw new HttpError(404, "COMMUNITY_VOTING_CAMPAIGN_NOT_FOUND", "Voting campaign not found.");
  if (row.campaign.status !== "review_pending") {
    throw new HttpError(409, "COMMUNITY_VOTING_CAMPAIGN_NOT_SUBMITTED", "Only a submitted voting draft can receive an Admin decision.");
  }
  const reason = body.reason?.trim() || null;
  if (body.decision !== "approve" && (!reason || reason.length < 5)) {
    throw new HttpError(400, "COMMUNITY_VOTING_REVIEW_REASON_REQUIRED", "Give at least five characters explaining the requested changes or rejection.");
  }
  if (body.decision === "approve") {
    if (row.project.status !== "approved" || row.project.deletedAt !== null) {
      throw new HttpError(409, "COMMUNITY_VOTING_PROJECT_NOT_PUBLIC", "The linked project must remain approved before voting can be approved.");
    }
    if (!row.campaign.maxRewardedVotes || row.campaign.maxRewardedVotes < 1) {
      throw new HttpError(409, "COMMUNITY_VOTING_REWARD_CONFIGURATION_INCOMPLETE", "The owner must set a funded E-Voting allocation and positive reward per vote.");
    }
  }

  const status = body.decision === "approve"
    ? "approved"
    : body.decision === "request_changes" ? "changes_requested" : "rejected";
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(communityVotingCampaigns)
      .set({
        status,
        isEnabled: false,
        isPubliclyVisible: false,
        reviewReason: reason,
        reviewedBy: account.clerkUserId,
        reviewedAt: now,
        contractConfigTxHash: null,
        contractConfiguredAt: null,
        updatedAt: now,
      })
      .where(eq(communityVotingCampaigns.id, row.campaign.id));
    await tx.insert(communityVotingAuditLogs).values({
      campaignId: row.campaign.id,
      actorUserId: account.clerkUserId,
      action: `admin_${body.decision}`,
      reason,
      details: {
        rewardAllocation: row.campaign.rewardAllocation,
        rewardPerVote: row.campaign.rewardPerVote,
        maxRewardedVotes: row.campaign.maxRewardedVotes,
      },
    });
  });
  res.json(ReviewCommunityVotingCampaignResponse.parse(await adminCampaignResponse(row.campaign.id)));
});

router.post("/admin/community-voting/campaigns/:campaignId/activate", async (req, res): Promise<void> => {
  const account = await requireAdmin(req);
  const { campaignId } = ActivateAdminCommunityVotingCampaignParams.parse(req.params);
  const body = ActivateAdminCommunityVotingCampaignBody.parse(req.body);
  const [row] = await db.select({
    campaign: communityVotingCampaigns,
    project: projects,
  }).from(communityVotingCampaigns)
    .innerJoin(projects, eq(communityVotingCampaigns.projectId, projects.id))
    .where(eq(communityVotingCampaigns.id, campaignId))
    .limit(1);
  if (!row) throw new HttpError(404, "COMMUNITY_VOTING_CAMPAIGN_NOT_FOUND", "Voting campaign not found.");
  const campaign = row.campaign;
  if (campaign.status !== "approved") {
    throw new HttpError(409, "COMMUNITY_VOTING_CAMPAIGN_NOT_APPROVED", "Admin approval is required before contract activation.");
  }
  if (!COMMUNITY_VOTING_REWARD_PAYOUTS_SUPPORTED) {
    throw new HttpError(
      503,
      "COMMUNITY_VOTING_REWARD_PAYOUTS_UNAVAILABLE",
      "Activation is blocked: the current contract does not escrow or distribute the configured per-vote reward.",
    );
  }
  const [gasAccount] = await db.select().from(communityVotingGasAccounts)
    .where(eq(communityVotingGasAccounts.campaignId, campaign.id))
    .limit(1);
  const projectTokenAddress = row.project.publishedSnapshot?.tokenContractAddress ?? row.project.tokenContractAddress;
  if (!gasAccount || !campaign.rewardTokenAddress || !campaign.rewardFundingWallet
    || campaign.rewardTokenDecimals === null || campaign.rewardAllocationRaw === null
    || campaign.rewardPerVoteRaw === null || !projectTokenAddress
    || !isAddress(campaign.rewardTokenAddress) || !isAddress(campaign.rewardFundingWallet)
    || projectTokenAddress.toLowerCase() !== campaign.rewardTokenAddress.toLowerCase()
    || gasAccount.walletIdentity !== campaign.rewardFundingWallet.toLowerCase()) {
    throw new HttpError(409, "COMMUNITY_VOTING_GAS_WALLET_REQUIRED", "The owner must verify a project gas wallet before funding the reward pool.");
  }
  const funding = {
    rewardTokenAddress: getAddress(campaign.rewardTokenAddress),
    fundingOwnerAddress: getAddress(campaign.rewardFundingWallet),
    rewardAllocationRaw: BigInt(campaign.rewardAllocationRaw),
    rewardPerVoteRaw: BigInt(campaign.rewardPerVoteRaw),
    rewardTokenDecimals: campaign.rewardTokenDecimals,
  };
  const { client, readiness } = await requireCommunityVotingConfiguration();
  if (!readiness.contractAddress) throw new HttpError(503, "COMMUNITY_VOTING_NOT_CONFIGURED", "The Testnet voting contract is not configured.");
  const activation = await verifyCommunityVotingActivation({
    campaign,
    transactionHash: body.transactionHash,
    client,
    contractAddress: readiness.contractAddress,
    funding,
  });
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(communityVotingCampaigns)
      .set({
        startsAt: activation.startsAt,
        endsAt: activation.endsAt,
        contractConfigTxHash: body.transactionHash.toLowerCase(),
        contractConfiguredAt: now,
        rewardTokenAddress: funding.rewardTokenAddress,
        rewardFundingWallet: funding.fundingOwnerAddress,
        rewardTokenDecimals: funding.rewardTokenDecimals,
        rewardAllocationRaw: funding.rewardAllocationRaw.toString(),
        rewardPerVoteRaw: funding.rewardPerVoteRaw.toString(),
        isEnabled: true,
        isPubliclyVisible: true,
        updatedAt: now,
      })
      .where(eq(communityVotingCampaigns.id, campaign.id));
    await tx.insert(communityVotingAuditLogs).values({
      campaignId: campaign.id,
      actorUserId: account.clerkUserId,
      action: "admin_confirmed_testnet_campaign",
      details: {
        transactionHash: body.transactionHash.toLowerCase(),
        rewardTokenAddress: funding.rewardTokenAddress,
        rewardFundingWallet: funding.fundingOwnerAddress,
        rewardAllocationRaw: funding.rewardAllocationRaw.toString(),
        rewardPerVoteRaw: funding.rewardPerVoteRaw.toString(),
      },
    });
  });
  res.json(ActivateAdminCommunityVotingCampaignResponse.parse(await adminCampaignResponse(campaign.id)));
});

router.patch("/admin/community-voting/campaigns/:campaignId/work-item", async (req, res): Promise<void> => {
  const account = await requireAdmin(req);
  const { campaignId } = ResolveAdminCommunityVotingWorkItemParams.parse(req.params);
  const { resolutionNote } = ResolveAdminCommunityVotingWorkItemBody.parse(req.body);
  const note = resolutionNote.trim();
  if (!note) throw new HttpError(400, "COMMUNITY_VOTING_WORK_NOTE_REQUIRED", "Add a short note about the completed closure review.");

  await db.transaction(async (tx) => {
    const [campaign] = await tx.select().from(communityVotingCampaigns)
      .where(eq(communityVotingCampaigns.id, campaignId))
      .for("update")
      .limit(1);
    if (!campaign?.finalizedAt) {
      throw new HttpError(409, "COMMUNITY_VOTING_CAMPAIGN_NOT_CLOSED", "The Admin follow-up is available only after a campaign closes.");
    }
    const [workItem] = await tx.select().from(communityVotingAdminWorkItems)
      .where(eq(communityVotingAdminWorkItems.campaignId, campaignId))
      .for("update")
      .limit(1);
    if (!workItem) throw new HttpError(404, "COMMUNITY_VOTING_WORK_ITEM_NOT_FOUND", "The voting closure follow-up was not found.");
    if (workItem.status === "resolved") {
      throw new HttpError(409, "COMMUNITY_VOTING_WORK_ITEM_RESOLVED", "This closure follow-up has already been resolved.");
    }
    const now = new Date();
    await tx.update(communityVotingAdminWorkItems)
      .set({ status: "resolved", resolvedAt: now, resolvedBy: account.clerkUserId, resolutionNote: note, updatedAt: now })
      .where(eq(communityVotingAdminWorkItems.id, workItem.id));
    await tx.insert(communityVotingAuditLogs).values({
      campaignId,
      actorUserId: account.clerkUserId,
      action: "admin_resolved_closure_follow_up",
      reason: note,
      details: { workItemId: workItem.id },
    });
  });

  res.json(ResolveAdminCommunityVotingWorkItemResponse.parse(await adminCampaignResponse(campaignId)));
});

router.get("/admin/community-voting/settings", async (req, res): Promise<void> => {
  await requireAdmin(req);
  res.json(await settingsResponse());
});

router.put("/admin/community-voting/settings", async (req, res): Promise<void> => {
  const account = await requireAdmin(req);
  const body = UpdateAdminCommunityVotingSettingsBody.parse(req.body);
  const settings = await ensureCommunityVotingSettings();
  const contractChanged = settings.contractAddress?.toLowerCase() !== body.contractAddress?.toLowerCase();
  const authorizerChanged = settings.authorizerAddress?.toLowerCase() !== body.authorizerAddress?.toLowerCase();
  const firstBlockChanged = settings.firstBlock !== body.firstBlock;
  if ((contractChanged || authorizerChanged || firstBlockChanged) && settings.isEnabled) {
    throw new HttpError(409, "COMMUNITY_VOTING_CONFIGURATION_ACTIVE", "Disable voting before changing the contract, authorizer, or deployment block.");
  }
  if (contractChanged) {
    const [existingVote] = await db.select({ id: communityVotingVotes.id }).from(communityVotingVotes).limit(1);
    if (existingVote) {
      throw new HttpError(409, "COMMUNITY_VOTING_CONFIGURATION_HAS_VOTES", "A contract with recorded votes cannot be replaced.");
    }
  }
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(communityVotingSettings)
      .set({
        contractAddress: body.contractAddress,
        authorizerAddress: body.authorizerAddress,
        firstBlock: body.firstBlock,
        lastIndexedBlock: contractChanged || firstBlockChanged
          ? Math.max(0, (body.firstBlock ?? 0) - 1)
          : settings.lastIndexedBlock,
        isEnabled: false,
        updatedBy: account.clerkUserId,
        updatedAt: now,
      })
      .where(eq(communityVotingSettings.id, "primary"));
    if (contractChanged) {
      await tx.update(communityVotingCampaigns)
        .set({
          isEnabled: false,
          isPubliclyVisible: false,
          contractConfigTxHash: null,
          contractConfiguredAt: null,
          updatedAt: now,
        })
        .where(sql`TRUE`);
    }
    await tx.insert(communityVotingAuditLogs).values({
      actorUserId: account.clerkUserId,
      action: "admin_updated_testnet_settings",
      details: {
        contractAddress: body.contractAddress,
        authorizerAddress: body.authorizerAddress,
        firstBlock: body.firstBlock,
        requestedEnabled: body.isEnabled,
      },
    });
  });

  const readiness = await getCommunityVotingReadiness();
  const configurationReady = readiness.rpcConfigured && readiness.signerKeyConfigured && readiness.chainVerified
    && readiness.contractCodeVerified && readiness.contractVersionVerified
    && readiness.signerMatches && !readiness.contractPaused
    && readiness.firstBlock !== null && readiness.deploymentBlockVerified;
  if (body.isEnabled && !configurationReady) {
    throw new HttpError(409, "COMMUNITY_VOTING_NOT_READY", readiness.blockReason ?? "The Testnet integration is not ready to enable.");
  }
  await db.update(communityVotingSettings)
    .set({ isEnabled: body.isEnabled, updatedAt: new Date() })
    .where(eq(communityVotingSettings.id, "primary"));
  res.json(await settingsResponse());
});

export default router;
