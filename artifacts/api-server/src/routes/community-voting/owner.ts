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
  projects,
} from "@workspace/db";
import { requireAccount } from "../../lib/authz";
import { hasProjectDeskAccess } from "../../lib/panel-access";
import { ensureCommunityVotingDraft } from "../../lib/community-voting-data";
import { calculateRewardVoteLimit } from "../../lib/campaign-tasks";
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
  return GetMyCommunityVotingCampaignResponse.parse({
    campaign: {
      id: campaign.id,
      projectId: project.id,
      projectName: project.publishedSnapshot?.name ?? project.name,
      status: campaign.status,
      startsAt: campaign.startsAt,
      endsAt: campaign.endsAt,
      rewardAllocation: campaign.rewardAllocation,
      rewardPerVote: campaign.rewardPerVote,
      rewardTokenSymbol: project.publishedSnapshot?.tokenSymbol ?? project.tokenSymbol,
      maxRewardedVotes: campaign.maxRewardedVotes,
      isEnabled: campaign.isEnabled,
      isPubliclyVisible: campaign.isPubliclyVisible,
      finalResult: campaign.finalResult,
      finalizedAt: campaign.finalizedAt,
      reviewReason: campaign.reviewReason,
      submittedAt: campaign.submittedAt,
      reviewedAt: campaign.reviewedAt,
      updatedAt: campaign.updatedAt,
    },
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
  let maxRewardedVotes: number;
  try {
    maxRewardedVotes = calculateRewardVoteLimit(body.rewardAllocation, body.rewardPerVote);
  } catch (error) {
    throw new HttpError(400, "COMMUNITY_VOTING_REWARD_CONFIGURATION_INVALID",
      error instanceof Error ? error.message : "Set a positive per-vote reward covered by the total allocation.");
  }

  const changedRules = campaign.rewardAllocation !== body.rewardAllocation
    || campaign.rewardPerVote !== body.rewardPerVote;
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(communityVotingCampaigns)
      .set({
        rewardAllocation: body.rewardAllocation,
        rewardPerVote: body.rewardPerVote,
        maxRewardedVotes,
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
        rewardAllocation: body.rewardAllocation,
        rewardPerVote: body.rewardPerVote,
        maxRewardedVotes,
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
  if (project.status !== "approved" || project.deletedAt !== null) {
    throw new HttpError(409, "PROJECT_NOT_PUBLIC", "The project listing must be approved before its voting draft can be submitted.");
  }
  if (!["draft", "changes_requested"].includes(campaign.status)) {
    throw new HttpError(409, "COMMUNITY_VOTING_DRAFT_NOT_SUBMITTABLE", "Only a draft or a draft returned for changes can be submitted.");
  }
  try {
    calculateRewardVoteLimit(campaign.rewardAllocation, campaign.rewardPerVote);
  } catch (error) {
    throw new HttpError(400, "COMMUNITY_VOTING_DRAFT_INCOMPLETE",
      error instanceof Error ? error.message : "Set a positive per-vote reward covered by the total allocation.");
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
      details: {
        projectId,
        rewardAllocation: campaign.rewardAllocation,
        rewardPerVote: campaign.rewardPerVote,
      },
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
