import { Router, type IRouter } from "express";
import { and, eq } from "drizzle-orm";
import {
  GetMyCommunityVotingCampaignParams,
  GetMyCommunityVotingCampaignResponse,
  SubmitMyCommunityVotingCampaignParams,
  SubmitMyCommunityVotingCampaignResponse,
  UpdateMyCommunityVotingCampaignBody,
  UpdateMyCommunityVotingCampaignParams,
  UpdateMyCommunityVotingCampaignResponse,
} from "@workspace/api-zod";
import {
  communityVotingAuditLogs,
  communityVotingCampaigns,
  db,
  projectCampaigns,
  projects,
} from "@workspace/db";
import { requireAccount } from "../../lib/authz";
import { hasProjectDeskAccess } from "../../lib/panel-access";
import { ensureCommunityVotingDraft } from "../../lib/community-voting-data";
import { HttpError } from "../../middlewares/errors";

const router: IRouter = Router();

async function requireOwnedProject(req: Parameters<typeof requireAccount>[0], projectId: string) {
  const account = await requireAccount(req);
  if (!hasProjectDeskAccess(account)) {
    throw new HttpError(403, "PROJECT_OWNER_ACCESS_REQUIRED", "Admin approval is required before you can use Project Desk.");
  }
  const [project] = await db.select().from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  if (!project || (project.ownerUserId !== account.clerkUserId && account.role !== "super_admin")) {
    throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  }
  return { account, project };
}

async function ownerResponse(projectId: string) {
  const [project] = await db.select().from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  if (!project) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  const campaign = await ensureCommunityVotingDraft(project.id, project.ownerUserId);
  const rewardCampaigns = await db.select().from(projectCampaigns)
    .where(and(
      eq(projectCampaigns.projectId, project.id),
      eq(projectCampaigns.isOfficial, false),
    ));
  const selectedReward = rewardCampaigns.find((item) => item.id === campaign.rewardCampaignId);
  return GetMyCommunityVotingCampaignResponse.parse({
    campaign: {
      id: campaign.id,
      projectId: project.id,
      projectName: project.publishedSnapshot?.name ?? project.name,
      status: campaign.status,
      startsAt: campaign.startsAt,
      endsAt: campaign.endsAt,
      rewardCampaignId: campaign.rewardCampaignId,
      rewardCampaignName: selectedReward?.publishedSnapshot?.name ?? selectedReward?.name ?? null,
      rewardTokenSymbol: selectedReward?.publishedSnapshot?.tokenSymbol ?? selectedReward?.tokenSymbol ?? null,
      rewardConfigurationRequired: campaign.rewardConfigurationRequired,
      minimumParticipation: campaign.minimumParticipation,
      positiveVoteTarget: campaign.positiveVoteTarget,
      isEnabled: campaign.isEnabled,
      isPubliclyVisible: campaign.isPubliclyVisible,
      reviewReason: campaign.reviewReason,
      submittedAt: campaign.submittedAt,
      reviewedAt: campaign.reviewedAt,
      updatedAt: campaign.updatedAt,
    },
    rewardCampaigns: rewardCampaigns.map((rewardCampaign) => ({
      id: rewardCampaign.id,
      name: rewardCampaign.publishedSnapshot?.name ?? rewardCampaign.name,
      tokenSymbol: rewardCampaign.publishedSnapshot?.tokenSymbol ?? rewardCampaign.tokenSymbol,
      status: rewardCampaign.status,
      isEnabled: rewardCampaign.isEnabled,
      startsAt: rewardCampaign.startsAt,
      endsAt: rewardCampaign.endsAt,
    })),
  });
}

router.get("/project-desk/projects/:projectId/community-voting", async (req, res): Promise<void> => {
  const { projectId } = GetMyCommunityVotingCampaignParams.parse(req.params);
  await requireOwnedProject(req, projectId);
  await ensureCommunityVotingDraftsForProject(projectId);
  res.json(await ownerResponse(projectId));
});

router.put("/project-desk/projects/:projectId/community-voting", async (req, res): Promise<void> => {
  const { projectId } = UpdateMyCommunityVotingCampaignParams.parse(req.params);
  const body = UpdateMyCommunityVotingCampaignBody.parse(req.body);
  const { account, project } = await requireOwnedProject(req, projectId);
  const campaign = await ensureCommunityVotingDraft(project.id, project.ownerUserId);

  if (project.isLocked) throw new HttpError(423, "PROJECT_LOCKED", "This project is locked and cannot be edited.");
  if (!["draft", "changes_requested"].includes(campaign.status)) {
    throw new HttpError(409, "COMMUNITY_VOTING_DRAFT_NOT_EDITABLE", "Only a draft or a draft returned for changes can be edited.");
  }
  if (body.endsAt <= body.startsAt || body.endsAt <= new Date()) {
    throw new HttpError(400, "COMMUNITY_VOTING_WINDOW_INVALID", "The voting end must be after its start and in the future.");
  }
  if (body.rewardCampaignId) {
    const [rewardCampaign] = await db.select().from(projectCampaigns)
      .where(and(
        eq(projectCampaigns.id, body.rewardCampaignId),
        eq(projectCampaigns.projectId, project.id),
        eq(projectCampaigns.isOfficial, false),
      ))
      .limit(1);
    if (!rewardCampaign) {
      throw new HttpError(400, "COMMUNITY_VOTING_REWARD_CAMPAIGN_INVALID", "Choose a reward campaign owned by this project.");
    }
  }

  const changedRules = campaign.startsAt?.getTime() !== body.startsAt.getTime()
    || campaign.endsAt?.getTime() !== body.endsAt.getTime()
    || campaign.rewardCampaignId !== body.rewardCampaignId;
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(communityVotingCampaigns)
      .set({
        startsAt: body.startsAt,
        endsAt: body.endsAt,
        rewardCampaignId: body.rewardCampaignId,
        status: "draft",
        isEnabled: false,
        isPubliclyVisible: false,
        contractConfigTxHash: changedRules ? null : campaign.contractConfigTxHash,
        contractConfiguredAt: changedRules ? null : campaign.contractConfiguredAt,
        reviewReason: null,
        reviewedBy: null,
        reviewedAt: null,
        submittedAt: null,
        updatedAt: now,
      })
      .where(eq(communityVotingCampaigns.id, campaign.id));
    await tx.insert(communityVotingAuditLogs).values({
      campaignId: campaign.id,
      actorUserId: account.clerkUserId,
      action: "owner_updated_draft",
      details: {
        startsAt: body.startsAt.toISOString(),
        endsAt: body.endsAt.toISOString(),
        rewardCampaignId: body.rewardCampaignId,
      },
    });
  });
  res.json(await ownerResponse(projectId));
});

router.post("/project-desk/projects/:projectId/community-voting/submit", async (req, res): Promise<void> => {
  const { projectId } = SubmitMyCommunityVotingCampaignParams.parse(req.params);
  const { account, project } = await requireOwnedProject(req, projectId);
  const campaign = await ensureCommunityVotingDraft(project.id, project.ownerUserId);
  if (project.isLocked) throw new HttpError(423, "PROJECT_LOCKED", "This project is locked and cannot be submitted.");
  if (project.status !== "approved" || !project.isEnabled || !project.isPubliclyVisible || !project.publishedSnapshot) {
    throw new HttpError(409, "PROJECT_NOT_PUBLIC", "The project listing must be approved and public before its voting draft can be submitted.");
  }
  if (!["draft", "changes_requested"].includes(campaign.status)) {
    throw new HttpError(409, "COMMUNITY_VOTING_DRAFT_NOT_SUBMITTABLE", "Only a draft or a draft returned for changes can be submitted.");
  }
  if (!campaign.startsAt || !campaign.endsAt || campaign.endsAt <= new Date()
    || (campaign.rewardConfigurationRequired && !campaign.rewardCampaignId)) {
    throw new HttpError(400, "COMMUNITY_VOTING_DRAFT_INCOMPLETE", campaign.rewardConfigurationRequired
      ? "Set a future voting window and link an existing reward campaign before submitting."
      : "Set a valid future voting window before submitting.");
  }
  if (campaign.rewardCampaignId) {
    const [rewardCampaign] = await db.select().from(projectCampaigns)
      .where(and(
        eq(projectCampaigns.id, campaign.rewardCampaignId),
        eq(projectCampaigns.projectId, project.id),
        eq(projectCampaigns.isOfficial, false),
      ))
      .limit(1);
    if (!rewardCampaign || rewardCampaign.status !== "approved" || !rewardCampaign.isEnabled || rewardCampaign.isLocked
      || !rewardCampaign.publishedSnapshot) {
      throw new HttpError(409, "COMMUNITY_VOTING_REWARD_CAMPAIGN_NOT_PUBLIC", "The linked reward campaign must be approved, enabled, and published.");
    }
  }

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(communityVotingCampaigns)
      .set({
        status: "review_pending",
        isEnabled: false,
        isPubliclyVisible: false,
        reviewReason: null,
        submittedAt: now,
        reviewedBy: null,
        reviewedAt: null,
        updatedAt: now,
      })
      .where(eq(communityVotingCampaigns.id, campaign.id));
    await tx.insert(communityVotingAuditLogs).values({
      campaignId: campaign.id,
      actorUserId: account.clerkUserId,
      action: "owner_submitted_draft",
      details: { projectId, rewardCampaignId: campaign.rewardCampaignId },
    });
  });
  res.json(SubmitMyCommunityVotingCampaignResponse.parse({ campaign: await ownerResponse(projectId).then((result) => result.campaign) }));
});

async function ensureCommunityVotingDraftsForProject(projectId: string) {
  const [project] = await db.select({ id: projects.id, ownerUserId: projects.ownerUserId }).from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  if (project) await ensureCommunityVotingDraft(project.id, project.ownerUserId);
}

export default router;
