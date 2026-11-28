import { Router, type IRouter } from "express";
import { and, eq } from "drizzle-orm";
import {
  CompleteCampaignTaskParams,
  CompleteCampaignTaskResponse,
  GetCampaignTaskProgressParams,
  GetCampaignTaskProgressResponse,
} from "@workspace/api-zod";
import { campaignTaskCompletions, db, projectCampaigns, projects } from "@workspace/db";
import { requireAccount } from "../../lib/authz";
import { buildUserTaskProgress, publishedCampaignTasks } from "../../lib/campaign-tasks";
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

  const [existing] = await db.select().from(campaignTaskCompletions).where(and(
    eq(campaignTaskCompletions.campaignId, campaign.id),
    eq(campaignTaskCompletions.userClerkId, account.clerkUserId),
    eq(campaignTaskCompletions.taskId, task.id),
  )).limit(1);
  if (existing) {
    res.json(CompleteCampaignTaskResponse.parse({
      campaignId: campaign.id,
      taskId: task.id,
      completedAt: existing.completedAt.toISOString(),
      rewardAmount: task.rewardAmount,
      tokenSymbol: campaign.tokenSymbol,
      newlyCompleted: false,
    }));
    return;
  }

  const now = new Date();
  if (now < campaign.startsAt || now >= campaign.endsAt) {
    throw new HttpError(409, "CAMPAIGN_NOT_ACTIVE", "This campaign is not currently accepting task completions.");
  }

  const [inserted] = await db.insert(campaignTaskCompletions).values({
    campaignId: campaign.id,
    userClerkId: account.clerkUserId,
    taskId: task.id,
  }).onConflictDoNothing().returning();
  if (inserted) {
    res.json(CompleteCampaignTaskResponse.parse({
      campaignId: campaign.id,
      taskId: task.id,
      completedAt: inserted.completedAt.toISOString(),
      rewardAmount: task.rewardAmount,
      tokenSymbol: campaign.tokenSymbol,
      newlyCompleted: true,
    }));
    return;
  }

  // A concurrent repeat click may win the unique insert after our first read.
  const [completed] = await db.select().from(campaignTaskCompletions).where(and(
    eq(campaignTaskCompletions.campaignId, campaign.id),
    eq(campaignTaskCompletions.userClerkId, account.clerkUserId),
    eq(campaignTaskCompletions.taskId, task.id),
  )).limit(1);
  if (!completed) {
    throw new HttpError(500, "CAMPAIGN_TASK_SAVE_FAILED", "Task progress could not be saved. Try again.");
  }
  res.json(CompleteCampaignTaskResponse.parse({
    campaignId: campaign.id,
    taskId: task.id,
    completedAt: completed.completedAt.toISOString(),
    rewardAmount: task.rewardAmount,
    tokenSymbol: campaign.tokenSymbol,
    newlyCompleted: false,
  }));
});

export default router;
