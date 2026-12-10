import { Router, type IRouter } from "express";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  ActivateAdminCommunityVotingCampaignBody,
  ActivateAdminCommunityVotingCampaignParams,
  ActivateAdminCommunityVotingCampaignResponse,
  GetAdminCommunityVotingSettingsResponse,
  ListAdminCommunityVotingCampaignsResponse,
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
  communityVotingCampaigns,
  communityVotingSettings,
  communityVotingVotes,
  db,
  projectCampaigns,
  projects,
} from "@workspace/db";
import { requireAdmin } from "../../lib/authz";
import { ensureCommunityVotingDrafts, getCampaignRecommendation, getCommunityVotingVoteCounts, indexFinalizedCommunityVotingVotes } from "../../lib/community-voting-data";
import {
  ensureCommunityVotingSettings,
  getCommunityVotingReadiness,
  requireCommunityVotingConfiguration,
  verifyCommunityVotingActivation,
} from "../../lib/community-voting-chain";
import { HttpError } from "../../middlewares/errors";

const router: IRouter = Router();
const MAX_VOTE_COUNT = 2_147_483_647;

async function adminCampaignResponse(campaignId: string) {
  const [row] = await db.select({
    campaign: communityVotingCampaigns,
    project: projects,
  }).from(communityVotingCampaigns)
    .innerJoin(projects, eq(communityVotingCampaigns.projectId, projects.id))
    .where(eq(communityVotingCampaigns.id, campaignId))
    .limit(1);
  if (!row) throw new HttpError(404, "COMMUNITY_VOTING_CAMPAIGN_NOT_FOUND", "Voting campaign not found.");
  const [rewardCampaign] = row.campaign.rewardCampaignId
    ? await db.select().from(projectCampaigns).where(eq(projectCampaigns.id, row.campaign.rewardCampaignId)).limit(1)
    : [];
  const counts = await getCommunityVotingVoteCounts([row.campaign.id]);
  const { yesVotes, noVotes } = counts.get(row.campaign.id) ?? { yesVotes: 0, noVotes: 0 };
  return {
    id: row.campaign.id,
    projectId: row.project.id,
    projectName: row.project.publishedSnapshot?.name ?? row.project.name,
    projectStatus: row.project.status,
    ownerUserId: row.project.ownerUserId,
    status: row.campaign.status,
    startsAt: row.campaign.startsAt,
    endsAt: row.campaign.endsAt,
    rewardCampaignId: row.campaign.rewardCampaignId,
    rewardCampaignName: rewardCampaign?.publishedSnapshot?.name ?? rewardCampaign?.name ?? null,
    rewardTokenSymbol: rewardCampaign?.publishedSnapshot?.tokenSymbol ?? rewardCampaign?.tokenSymbol ?? null,
    rewardConfigurationRequired: row.campaign.rewardConfigurationRequired,
    minimumParticipation: row.campaign.minimumParticipation,
    positiveVoteTarget: row.campaign.positiveVoteTarget,
    isEnabled: row.campaign.isEnabled,
    isPubliclyVisible: row.campaign.isPubliclyVisible,
    displayOrder: row.campaign.displayOrder,
    reviewReason: row.campaign.reviewReason,
    submittedAt: row.campaign.submittedAt,
    reviewedAt: row.campaign.reviewedAt,
    yesVotes,
    noVotes,
    totalVotes: yesVotes + noVotes,
    recommendation: getCampaignRecommendation(row.campaign, yesVotes, noVotes),
    contractCampaignCreated: Boolean(row.campaign.contractConfigTxHash),
    updatedAt: row.campaign.updatedAt,
  };
}

async function settingsResponse() {
  const [settings] = await db.select().from(communityVotingSettings)
    .where(eq(communityVotingSettings.id, "primary"))
    .limit(1);
  const readiness = await getCommunityVotingReadiness();
  return GetAdminCommunityVotingSettingsResponse.parse({
    ...readiness,
    requireRewardCampaignForNewListings: settings?.requireRewardCampaignForNewListings ?? true,
  });
}

router.get("/admin/community-voting/campaigns", async (req, res): Promise<void> => {
  await requireAdmin(req);
  await ensureCommunityVotingDrafts();
  const readiness = await getCommunityVotingReadiness();
  if (readiness.ready) await indexFinalizedCommunityVotingVotes();

  const rows = await db.select({
    campaign: communityVotingCampaigns,
    project: projects,
  }).from(communityVotingCampaigns)
    .innerJoin(projects, eq(communityVotingCampaigns.projectId, projects.id))
    .orderBy(communityVotingCampaigns.updatedAt);
  const counts = await getCommunityVotingVoteCounts(rows.map(({ campaign }) => campaign.id));
  const items = await Promise.all(rows.map(async ({ campaign, project }) => {
    const [rewardCampaign] = campaign.rewardCampaignId
      ? await db.select().from(projectCampaigns).where(eq(projectCampaigns.id, campaign.rewardCampaignId)).limit(1)
      : [];
    const { yesVotes, noVotes } = counts.get(campaign.id) ?? { yesVotes: 0, noVotes: 0 };
    return {
      id: campaign.id,
      projectId: project.id,
      projectName: project.publishedSnapshot?.name ?? project.name,
      projectStatus: project.status,
      ownerUserId: project.ownerUserId,
      status: campaign.status,
      startsAt: campaign.startsAt,
      endsAt: campaign.endsAt,
      rewardCampaignId: campaign.rewardCampaignId,
      rewardCampaignName: rewardCampaign?.publishedSnapshot?.name ?? rewardCampaign?.name ?? null,
      rewardTokenSymbol: rewardCampaign?.publishedSnapshot?.tokenSymbol ?? rewardCampaign?.tokenSymbol ?? null,
      rewardConfigurationRequired: campaign.rewardConfigurationRequired,
      minimumParticipation: campaign.minimumParticipation,
      positiveVoteTarget: campaign.positiveVoteTarget,
      isEnabled: campaign.isEnabled,
      isPubliclyVisible: campaign.isPubliclyVisible,
      displayOrder: campaign.displayOrder,
      reviewReason: campaign.reviewReason,
      submittedAt: campaign.submittedAt,
      reviewedAt: campaign.reviewedAt,
      yesVotes,
      noVotes,
      totalVotes: yesVotes + noVotes,
      recommendation: getCampaignRecommendation(campaign, yesVotes, noVotes),
      contractCampaignCreated: Boolean(campaign.contractConfigTxHash),
      updatedAt: campaign.updatedAt,
    };
  }));
  res.json(ListAdminCommunityVotingCampaignsResponse.parse({ items }));
});

router.patch("/admin/community-voting/campaigns/:campaignId", async (req, res): Promise<void> => {
  const account = await requireAdmin(req);
  const { campaignId } = UpdateAdminCommunityVotingCampaignParams.parse(req.params);
  const body = UpdateAdminCommunityVotingCampaignBody.parse(req.body);
  const [campaign] = await db.select().from(communityVotingCampaigns)
    .where(eq(communityVotingCampaigns.id, campaignId))
    .limit(1);
  if (!campaign) throw new HttpError(404, "COMMUNITY_VOTING_CAMPAIGN_NOT_FOUND", "Voting campaign not found.");

  const startsAt = Object.hasOwn(body, "startsAt") ? body.startsAt : campaign.startsAt;
  const endsAt = Object.hasOwn(body, "endsAt") ? body.endsAt : campaign.endsAt;
  const minimumParticipation = Object.hasOwn(body, "minimumParticipation")
    ? body.minimumParticipation : campaign.minimumParticipation;
  const positiveVoteTarget = body.positiveVoteTarget ?? campaign.positiveVoteTarget;
  if (startsAt && endsAt && (endsAt <= startsAt || endsAt <= new Date())) {
    throw new HttpError(400, "COMMUNITY_VOTING_WINDOW_INVALID", "The voting end must be after its start and in the future.");
  }
  if ((minimumParticipation != null && minimumParticipation > MAX_VOTE_COUNT)
    || positiveVoteTarget > MAX_VOTE_COUNT) {
    throw new HttpError(400, "COMMUNITY_VOTING_COUNT_TOO_LARGE", "Vote thresholds exceed the supported Testnet counter range.");
  }
  const rulesChanged = startsAt?.getTime() !== campaign.startsAt?.getTime()
    || endsAt?.getTime() !== campaign.endsAt?.getTime()
    || minimumParticipation !== campaign.minimumParticipation
    || positiveVoteTarget !== campaign.positiveVoteTarget;
  if (rulesChanged && campaign.contractConfigTxHash) {
    const [vote] = await db.select({ id: communityVotingVotes.id }).from(communityVotingVotes)
      .where(eq(communityVotingVotes.campaignId, campaign.id))
      .limit(1);
    const started = campaign.startsAt !== null && campaign.startsAt <= new Date();
    if (vote || started) {
      throw new HttpError(409, "COMMUNITY_VOTING_RULES_LOCKED", "The approved rules cannot change after the voting window starts or a vote is recorded.");
    }
  }

  const nextIsEnabled = body.isEnabled ?? campaign.isEnabled;
  const nextIsPubliclyVisible = body.isPubliclyVisible ?? campaign.isPubliclyVisible;
  if (rulesChanged && (body.isEnabled === true || body.isPubliclyVisible === true)) {
    throw new HttpError(409, "COMMUNITY_VOTING_REQUIRES_REACTIVATION", "Save the changed rules, then configure and verify the Testnet campaign again before enabling it.");
  }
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
        startsAt,
        endsAt,
        minimumParticipation,
        positiveVoteTarget,
        isEnabled: rulesChanged ? false : nextIsEnabled,
        isPubliclyVisible: rulesChanged ? false : nextIsPubliclyVisible,
        displayOrder: body.displayOrder ?? campaign.displayOrder,
        contractConfigTxHash: rulesChanged ? null : campaign.contractConfigTxHash,
        contractConfiguredAt: rulesChanged ? null : campaign.contractConfiguredAt,
        updatedAt: now,
      })
      .where(eq(communityVotingCampaigns.id, campaign.id));
    await tx.insert(communityVotingAuditLogs).values({
      campaignId: campaign.id,
      actorUserId: account.clerkUserId,
      action: "admin_updated_campaign",
      details: {
        startsAt: startsAt?.toISOString() ?? null,
        endsAt: endsAt?.toISOString() ?? null,
        minimumParticipation,
        positiveVoteTarget,
        isEnabled: rulesChanged ? false : nextIsEnabled,
        isPubliclyVisible: rulesChanged ? false : nextIsPubliclyVisible,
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
    if (row.project.status !== "approved" || !row.project.isEnabled || !row.project.isPubliclyVisible
      || row.project.isLocked || !row.project.publishedSnapshot) {
      throw new HttpError(409, "COMMUNITY_VOTING_PROJECT_NOT_PUBLIC", "The linked project must remain approved and public before voting can be approved.");
    }
    if (!row.campaign.startsAt || !row.campaign.endsAt || row.campaign.endsAt <= new Date()
      || !row.campaign.minimumParticipation || row.campaign.positiveVoteTarget < 1) {
      throw new HttpError(409, "COMMUNITY_VOTING_RULES_INCOMPLETE", "Set a valid schedule, positive-vote target, and Admin-defined minimum participation before approval.");
    }
    const [rewardCampaign] = row.campaign.rewardCampaignId
      ? await db.select().from(projectCampaigns)
        .where(and(
          eq(projectCampaigns.id, row.campaign.rewardCampaignId),
          eq(projectCampaigns.projectId, row.project.id),
          eq(projectCampaigns.isOfficial, false),
        ))
        .limit(1)
      : [];
    if ((row.campaign.rewardConfigurationRequired || row.campaign.rewardCampaignId) && !rewardCampaign) {
      throw new HttpError(409, "COMMUNITY_VOTING_REWARD_CAMPAIGN_NOT_PUBLIC", "The linked reward campaign must be approved, enabled, and published.");
    }
    if (rewardCampaign && (rewardCampaign.status !== "approved" || !rewardCampaign.isEnabled || rewardCampaign.isLocked
      || !rewardCampaign.publishedSnapshot)) {
      throw new HttpError(409, "COMMUNITY_VOTING_REWARD_CAMPAIGN_NOT_PUBLIC", "The linked reward campaign must be approved, enabled, and published.");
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
        positiveVoteTarget: row.campaign.positiveVoteTarget,
        minimumParticipation: row.campaign.minimumParticipation,
      },
    });
  });
  res.json(ReviewCommunityVotingCampaignResponse.parse(await adminCampaignResponse(row.campaign.id)));
});

router.post("/admin/community-voting/campaigns/:campaignId/activate", async (req, res): Promise<void> => {
  const account = await requireAdmin(req);
  const { campaignId } = ActivateAdminCommunityVotingCampaignParams.parse(req.params);
  const body = ActivateAdminCommunityVotingCampaignBody.parse(req.body);
  const [campaign] = await db.select().from(communityVotingCampaigns)
    .where(eq(communityVotingCampaigns.id, campaignId))
    .limit(1);
  if (!campaign) throw new HttpError(404, "COMMUNITY_VOTING_CAMPAIGN_NOT_FOUND", "Voting campaign not found.");
  if (campaign.status !== "approved") {
    throw new HttpError(409, "COMMUNITY_VOTING_CAMPAIGN_NOT_APPROVED", "Admin approval is required before contract activation.");
  }
  const { client, readiness } = await requireCommunityVotingConfiguration();
  if (!readiness.contractAddress) throw new HttpError(503, "COMMUNITY_VOTING_NOT_CONFIGURED", "The Testnet voting contract is not configured.");
  await verifyCommunityVotingActivation({
    campaign,
    transactionHash: body.transactionHash,
    client,
    contractAddress: readiness.contractAddress,
  });
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(communityVotingCampaigns)
      .set({
        contractConfigTxHash: body.transactionHash.toLowerCase(),
        contractConfiguredAt: now,
        isEnabled: false,
        isPubliclyVisible: false,
        updatedAt: now,
      })
      .where(eq(communityVotingCampaigns.id, campaign.id));
    await tx.insert(communityVotingAuditLogs).values({
      campaignId: campaign.id,
      actorUserId: account.clerkUserId,
      action: "admin_confirmed_testnet_campaign",
      details: { transactionHash: body.transactionHash.toLowerCase() },
    });
  });
  res.json(ActivateAdminCommunityVotingCampaignResponse.parse(await adminCampaignResponse(campaign.id)));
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
        requireRewardCampaignForNewListings: body.requireRewardCampaignForNewListings,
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
        requireRewardCampaignForNewListings: body.requireRewardCampaignForNewListings,
      },
    });
  });

  const readiness = await getCommunityVotingReadiness();
  const configurationReady = readiness.rpcConfigured && readiness.signerKeyConfigured && readiness.chainVerified
    && readiness.contractCodeVerified && readiness.signerMatches && !readiness.contractPaused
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
