import { Router, type IRouter } from "express";
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import {
  AdminUpdateProjectBody,
  AdminUpdateProjectParams,
  AdminUpdateProjectResponse,
  AdminUpdateProjectCampaignBody,
  AdminUpdateProjectCampaignParams,
  AdminUpdateProjectCampaignResponse,
  DecideProjectOwnerRequestBody,
  DecideProjectOwnerRequestParams,
  DecideProjectOwnerRequestResponse,
  ListAdminProjectCampaignsResponse,
  ListAdminProjectOwnerRequestsResponse,
  ListAdminProjectsResponse,
  ReviewProjectBody,
  ReviewProjectParams,
  ReviewProjectResponse,
  ReviewProjectCampaignBody,
  ReviewProjectCampaignParams,
  ReviewProjectCampaignResponse,
  UpdateProjectControlsBody,
  UpdateProjectControlsParams,
  UpdateProjectControlsResponse,
  UpdateProjectCampaignControlsBody,
  UpdateProjectCampaignControlsParams,
  UpdateProjectCampaignControlsResponse,
} from "@workspace/api-zod";
import {
  adminActivity,
  appUsers,
  campaignFundingMonitor,
  campaignTaskCompletions,
  db,
  inAppNotifications,
  platformSettings,
  projectCampaigns,
  projectOwnerRequests,
  projects,
} from "@workspace/db";
import { campaignRecord, campaignSnapshot, projectAssetPath, projectImagePathsValid, projectRecord, projectSnapshot } from "../../lib/project-desk";
import { isValidProjectImage, verifyProjectAssetPdf } from "../../lib/project-asset-storage";
import { requireAdmin } from "../../lib/authz";
import {
  campaignTaskIdsWithProtectedChanges,
  hasDuplicateCampaignTaskIds,
  normalizeCampaignTasks,
} from "../../lib/campaign-tasks";
import { getAdditionalNetworkForListing, getDiscoveryStatus, readDiscoverySettings } from "../../lib/discovery";
import { HttpError } from "../../middlewares/errors";

const router: IRouter = Router();

function snapshotDate(value: unknown, fallback: Date): Date {
  if (typeof value !== "string") return fallback;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed) : fallback;
}

function requireRejectionReason(reason: string | null | undefined): string {
  const cleaned = reason?.trim() ?? "";
  if (!cleaned) throw new HttpError(400, "REVIEW_REASON_REQUIRED", "Add a reason when rejecting a request.");
  return cleaned;
}

router.get("/admin/project-desk/owner-requests", async (req, res): Promise<void> => {
  await requireAdmin(req);
  const rows = await db.select({
    id: projectOwnerRequests.id,
    applicantEmail: appUsers.email,
    message: projectOwnerRequests.message,
    status: projectOwnerRequests.status,
    createdAt: projectOwnerRequests.createdAt,
  }).from(projectOwnerRequests)
    .leftJoin(appUsers, eq(projectOwnerRequests.applicantUserId, appUsers.clerkUserId))
    .orderBy(desc(projectOwnerRequests.createdAt))
    .limit(200);
  res.json(ListAdminProjectOwnerRequestsResponse.parse({
    items: rows.map((row) => ({
      ...row,
      status: row.status as "pending" | "approved" | "rejected",
      createdAt: row.createdAt.toISOString(),
    })),
  }));
});

router.post("/admin/project-desk/owner-requests/:requestId/decision", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const params = DecideProjectOwnerRequestParams.safeParse(req.params);
  const parsed = DecideProjectOwnerRequestBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "OWNER_REQUEST_NOT_FOUND", "Owner-access request not found.");
  if (!parsed.success) throw new HttpError(400, "INVALID_OWNER_DECISION", "Choose whether to approve or reject this request.");
  const reason = parsed.data.decision === "reject" ? requireRejectionReason(parsed.data.reason) : parsed.data.reason?.trim() || null;
  const reviewedAt = new Date();
  const result = await db.transaction(async (tx) => {
    const [request] = await tx.update(projectOwnerRequests).set({
      status: parsed.data.decision === "approve" ? "approved" : "rejected",
      reviewReason: reason,
      reviewedBy: admin.clerkUserId,
      reviewedAt,
    }).where(and(
      eq(projectOwnerRequests.id, params.data.requestId),
      eq(projectOwnerRequests.status, "pending"),
    )).returning();
    if (!request) return null;
    let applicantRole = "user";
    if (parsed.data.decision === "approve") {
      const [applicant] = await tx.update(appUsers).set({ role: "project_owner" })
        .where(and(
          eq(appUsers.clerkUserId, request.applicantUserId),
          eq(appUsers.role, "user"),
          eq(appUsers.status, "active"),
          isNotNull(appUsers.emailVerifiedAt),
        )).returning({ clerkUserId: appUsers.clerkUserId });
      if (!applicant) {
        throw new HttpError(409, "OWNER_REQUEST_ACCOUNT_UNAVAILABLE", "The applicant must have an active, verified account before approval.");
      }
      applicantRole = "project_owner";
    }
    await tx.insert(inAppNotifications).values({
      clerkUserId: request.applicantUserId,
      subject: parsed.data.decision === "approve" ? "Project Desk access approved" : "Project Desk access not approved",
      body: parsed.data.decision === "approve"
        ? "Your account can now open Project Desk and submit projects for review."
        : `Your Project Desk request was not approved. Reason: ${reason}`,
      kind: "service",
    });
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: parsed.data.decision === "approve" ? "project_owner_access_approved" : "project_owner_access_rejected",
      targetId: request.id,
    });
    return { request, applicantRole };
  });
  if (!result) throw new HttpError(409, "OWNER_REQUEST_ALREADY_REVIEWED", "This request has already been reviewed.");
  res.json(DecideProjectOwnerRequestResponse.parse({
    status: result.request.status,
    requestId: result.request.id,
    message: result.request.message,
    reviewReason: result.request.reviewReason,
    createdAt: result.request.createdAt.toISOString(),
    reviewedAt: result.request.reviewedAt?.toISOString() ?? null,
  }));
});

router.get("/admin/project-desk/projects", async (req, res): Promise<void> => {
  await requireAdmin(req);
  const rows = await db.select({
    project: projects,
    ownerEmail: appUsers.email,
  }).from(projects)
    .leftJoin(appUsers, eq(projects.ownerUserId, appUsers.clerkUserId))
    .orderBy(desc(projects.updatedAt))
    .limit(500);
  res.json(ListAdminProjectsResponse.parse({
    items: rows.map(({ project, ownerEmail }) => ({
      ...projectRecord(project),
      ownerEmail,
      hasPublishedSnapshot: project.publishedSnapshot !== null,
    })),
  }));
});

router.patch("/admin/project-desk/projects/:projectId", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const params = AdminUpdateProjectParams.safeParse(req.params);
  const parsed = AdminUpdateProjectBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  if (!parsed.success) throw new HttpError(400, "INVALID_PROJECT", "Complete the required project fields.");
  const discoverySettings = await readDiscoverySettings();
  const network = getAdditionalNetworkForListing(parsed.data.network, discoverySettings.additionalNetworks);
  if (!network) throw new HttpError(400, "UNSUPPORTED_BLOCKCHAIN_NETWORK", "Choose one of the supported blockchain networks.");
  if (!projectAssetPath(params.data.projectId, parsed.data.logoPath)
    || !projectAssetPath(params.data.projectId, parsed.data.bannerPath)
    || !projectImagePathsValid(params.data.projectId, parsed.data.projectImages)
    || (parsed.data.projectDocuments ?? []).some((document) => !document.objectPath || !projectAssetPath(params.data.projectId, document.objectPath))) {
    throw new HttpError(400, "INVALID_PROJECT_ASSET", "Project images must use this project's private storage.");
  }
  const category = parsed.data.category?.trim() || null;
  if (category && discoverySettings.categories.length > 0
    && !discoverySettings.categories.some((option) => option.toLocaleLowerCase() === category.toLocaleLowerCase())) {
    throw new HttpError(400, "INVALID_PROJECT_CATEGORY", "Choose a project category configured by Admin.");
  }
  const [existing] = await db.select().from(projects).where(eq(projects.id, params.data.projectId)).limit(1);
  if (!existing) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  const projectDocuments = parsed.data.projectDocuments
    ? parsed.data.projectDocuments.map((document) => {
      if (!document.objectPath) throw new HttpError(400, "INVALID_PROJECT_ASSET", "Each saved project PDF must include its private storage path.");
      return {
        id: document.id,
        fileName: document.fileName,
        objectPath: document.objectPath,
        size: document.size,
      };
    })
    : existing.projectDocuments;
  const next = {
    ...parsed.data,
    network: network.name,
    companyName: parsed.data.companyName?.trim() || null,
    category,
    logoPath: parsed.data.logoPath ?? null,
    bannerPath: parsed.data.bannerPath ?? null,
    projectImages: parsed.data.projectImages ?? [],
    projectDocuments,
    tokenDeployed: parsed.data.tokenDeployed ?? existing.tokenDeployed,
    tokenContractAddress: parsed.data.tokenContractAddress === undefined
      ? existing.tokenContractAddress
      : parsed.data.tokenContractAddress?.trim() || null,
    documentationUrl: parsed.data.documentationUrl?.trim() || null,
    additionalInformation: parsed.data.additionalInformation ?? null,
  };
  const updated = await db.transaction(async (tx) => {
    const [saved] = await tx.update(projects).set({
      ...next,
      status: "review_pending",
      reviewReason: null,
      submittedAt: new Date(),
      version: existing.version + 1,
      updatedAt: new Date(),
    }).where(and(
      eq(projects.id, existing.id),
      eq(projects.version, existing.version),
      eq(projects.status, existing.status),
    )).returning();
    if (!saved) return null;
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: "project_admin_updated",
      targetId: existing.id,
    });
    return saved;
  });
  if (!updated) throw new HttpError(409, "PROJECT_UPDATE_CONFLICT", "The project changed while it was being edited. Refresh and try again.");
  res.json(AdminUpdateProjectResponse.parse(projectRecord(updated)));
});

router.post("/admin/project-desk/projects/:projectId/review", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const params = ReviewProjectParams.safeParse(req.params);
  const parsed = ReviewProjectBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  if (!parsed.success) throw new HttpError(400, "INVALID_PROJECT_REVIEW", "Choose whether to approve, request changes, or reject the project.");
  const reason = parsed.data.decision === "reject" || parsed.data.decision === "request_changes"
    ? requireRejectionReason(parsed.data.reason)
    : parsed.data.reason?.trim() || null;
  const [project] = await db.select().from(projects).where(eq(projects.id, params.data.projectId)).limit(1);
  if (!project) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  if (project.status !== "review_pending") throw new HttpError(409, "PROJECT_NOT_PENDING", "Only a submitted project can be reviewed.");
  if (parsed.data.decision === "approve" && (!project.logoPath || !project.bannerPath)) {
    throw new HttpError(409, "PROJECT_INCOMPLETE", "The project needs both logo and banner before approval.");
  }
  if (parsed.data.decision === "approve") {
    const mediaValid = await Promise.all([
      isValidProjectImage(project.logoPath, project.id),
      isValidProjectImage(project.bannerPath, project.id),
      ...project.projectImages.map((imagePath) => isValidProjectImage(imagePath, project.id)),
      ...project.projectDocuments.map((document) => verifyProjectAssetPdf(document.objectPath, project.id, document.size).then(() => true)),
    ]);
    if (mediaValid.some((valid) => !valid)) {
      throw new HttpError(409, "PROJECT_IMAGES_INVALID", "Upload valid project images and PDF documents before approving.");
    }
  }
  const updatedAt = new Date(Math.max(Date.now(), project.updatedAt.getTime() + 1));
  const updated = await db.transaction(async (tx) => {
    const [saved] = await tx.update(projects).set(parsed.data.decision === "approve" ? {
      status: "approved",
      isEnabled: true,
      reviewReason: null,
      reviewedBy: admin.clerkUserId,
      reviewedAt: updatedAt,
      publishedSnapshot: projectSnapshot(project),
      approvedVersion: project.version,
      updatedAt,
    } : parsed.data.decision === "request_changes" ? {
      status: "changes_requested",
      isEnabled: project.publishedSnapshot ? project.isEnabled : false,
      reviewReason: reason,
      reviewedBy: admin.clerkUserId,
      reviewedAt: updatedAt,
      updatedAt,
    } : {
      status: "rejected",
      isEnabled: project.publishedSnapshot ? project.isEnabled : false,
      reviewReason: reason,
      reviewedBy: admin.clerkUserId,
      reviewedAt: updatedAt,
      updatedAt,
    }).where(and(
      eq(projects.id, project.id),
      eq(projects.status, "review_pending"),
      eq(projects.version, project.version),
    )).returning();
    if (!saved) return null;
    await tx.insert(inAppNotifications).values({
      clerkUserId: project.ownerUserId,
      subject: parsed.data.decision === "approve" ? "Project listing approved" : parsed.data.decision === "request_changes" ? "Project listing needs changes" : "Project listing not approved",
      body: parsed.data.decision === "approve"
        ? `${project.name} has been approved and is eligible for public visibility.`
        : parsed.data.decision === "request_changes"
          ? `${project.name} needs changes before it can be approved. Admin note: ${reason}`
          : `${project.name} was not approved. Reason: ${reason}`,
      kind: "service",
    });
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: parsed.data.decision === "approve" ? "project_approved" : parsed.data.decision === "request_changes" ? "project_changes_requested" : "project_rejected",
      targetId: project.id,
    });
    return saved;
  });
  if (!updated) throw new HttpError(409, "PROJECT_REVIEW_CONFLICT", "The project changed during review. Refresh and try again.");
  res.json(ReviewProjectResponse.parse(projectRecord(updated)));
});

router.patch("/admin/project-desk/projects/:projectId/controls", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const params = UpdateProjectControlsParams.safeParse(req.params);
  const parsed = UpdateProjectControlsBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  if (!parsed.success || (parsed.data.isEnabled === undefined && parsed.data.isLocked === undefined)) {
    throw new HttpError(400, "INVALID_PROJECT_CONTROLS", "Choose whether to enable, disable, lock or unlock the project.");
  }
  const [project] = await db.select().from(projects).where(eq(projects.id, params.data.projectId)).limit(1);
  if (!project) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  if (parsed.data.isEnabled === true && !project.publishedSnapshot) {
    throw new HttpError(409, "PROJECT_NOT_APPROVED", "A project must be approved before it can be enabled.");
  }
  const updatedAt = new Date(Math.max(Date.now(), project.updatedAt.getTime() + 1));
  const updated = await db.transaction(async (tx) => {
    const [saved] = await tx.update(projects).set({ ...parsed.data, updatedAt })
      .where(and(
        eq(projects.id, project.id),
        eq(projects.version, project.version),
        sql`${projects.updatedAt} >= ${project.updatedAt} AND ${projects.updatedAt} < ${new Date(project.updatedAt.getTime() + 1)}`,
      )).returning();
    if (!saved) return null;
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: "project_controls_updated",
      targetId: project.id,
    });
    return saved;
  });
  if (!updated) throw new HttpError(409, "PROJECT_CONTROL_CONFLICT", "The project changed while controls were being updated. Refresh and try again.");
  res.json(UpdateProjectControlsResponse.parse(projectRecord(updated)));
});

router.get("/admin/project-desk/campaigns", async (req, res): Promise<void> => {
  await requireAdmin(req);
  const rows = await db.select().from(projectCampaigns)
    .where(eq(projectCampaigns.isOfficial, false))
    .orderBy(desc(projectCampaigns.updatedAt))
    .limit(500);
  const fundingRows = rows.length
    ? await db.select({
      campaignId: campaignFundingMonitor.campaignId,
      completedAt: campaignFundingMonitor.completedAt,
    }).from(campaignFundingMonitor)
      .where(inArray(campaignFundingMonitor.campaignId, rows.map((campaign) => campaign.id)))
    : [];
  const completedByCampaign = new Map(fundingRows.map((row) => [row.campaignId, row.completedAt]));
  res.json(ListAdminProjectCampaignsResponse.parse({
    items: rows.map((campaign) => ({
      ...campaignRecord(campaign),
      publicDiscoveryStatus: getDiscoveryStatus({
        startsAt: snapshotDate(campaign.publishedSnapshot?.startsAt, campaign.startsAt),
        endsAt: snapshotDate(campaign.publishedSnapshot?.endsAt, campaign.endsAt),
        enabled: campaign.isEnabled,
        statusOverride: campaign.statusOverride as "inactive" | "complete" | null,
        fundingCompletedAt: completedByCampaign.get(campaign.id) ?? null,
      }),
    })),
  }));
});

router.patch("/admin/project-desk/campaigns/:campaignId", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const params = AdminUpdateProjectCampaignParams.safeParse(req.params);
  const parsed = AdminUpdateProjectCampaignBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "Campaign configuration not found.");
  if (!parsed.success || Object.keys(parsed.data).length === 0) {
    throw new HttpError(400, "INVALID_CAMPAIGN", "Provide at least one valid campaign section to save.");
  }
  const patch = parsed.data;
  const discoverySettings = patch.network !== undefined ? await readDiscoverySettings() : null;
  const network = patch.network !== undefined
    ? getAdditionalNetworkForListing(patch.network, discoverySettings?.additionalNetworks ?? [])
    : null;
  if (patch.network !== undefined && !network) {
    throw new HttpError(400, "UNSUPPORTED_BLOCKCHAIN_NETWORK", "Choose one of the supported blockchain networks.");
  }
  const [existing] = await db.select().from(projectCampaigns).where(eq(projectCampaigns.id, params.data.campaignId)).limit(1);
  if (!existing) throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "Campaign configuration not found.");
  if (existing.isOfficial || !existing.projectId) {
    throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "Manage the official ALC campaign in its separate Admin section.");
  }
  const [project] = await db.select({ id: projects.id }).from(projects)
    .where(eq(projects.id, existing.projectId)).limit(1);
  if (!project) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");

  if (patch.startsAt !== undefined || patch.endsAt !== undefined) {
    const startsAt = new Date(patch.startsAt ?? existing.startsAt).getTime();
    const endsAt = new Date(patch.endsAt ?? existing.endsAt).getTime();
    if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt) || endsAt <= startsAt) {
      throw new HttpError(400, "INVALID_CAMPAIGN_DATES", "Campaign end time must be after its start time.");
    }
  }
  if (patch.tasks) {
    if (hasDuplicateCampaignTaskIds(patch.tasks)) {
      throw new HttpError(400, "DUPLICATE_CAMPAIGN_TASK_IDS", "Each existing campaign task can appear only once.");
    }
    const protectedTaskIds = campaignTaskIdsWithProtectedChanges(existing.tasks, patch.tasks);
    if (protectedTaskIds.length > 0) {
      const [participation] = await db.select({ id: campaignTaskCompletions.id })
        .from(campaignTaskCompletions)
        .where(and(
          eq(campaignTaskCompletions.campaignId, existing.id),
          eq(campaignTaskCompletions.verificationStatus, "verified"),
          inArray(campaignTaskCompletions.taskId, protectedTaskIds),
        ))
        .limit(1);
      if (participation) {
        throw new HttpError(
          409,
          "CAMPAIGN_TASK_HAS_PARTICIPATION",
          "Tasks with recorded participation cannot be removed or have their reward changed. Existing participation and claim records are protected.",
        );
      }
    }
  }

  const nextUpdatedAt = new Date(Math.max(Date.now(), existing.updatedAt.getTime() + 1));
  const updateValues: Partial<typeof projectCampaigns.$inferInsert> = {
    status: "review_pending",
    reviewReason: null,
    submittedAt: new Date(),
    updatedAt: nextUpdatedAt,
  };
  if (patch.name !== undefined) updateValues.name = patch.name;
  if (patch.description !== undefined) updateValues.description = patch.description;
  if (patch.startsAt !== undefined) updateValues.startsAt = new Date(patch.startsAt);
  if (patch.endsAt !== undefined) updateValues.endsAt = new Date(patch.endsAt);
  if (network) updateValues.network = network.name;
  if (patch.airdropType !== undefined) updateValues.airdropType = patch.airdropType;
  if (patch.campaignContractAddress !== undefined) {
    updateValues.campaignContractAddress = patch.campaignContractAddress?.trim() || null;
  }
  if (patch.tasks !== undefined) updateValues.tasks = normalizeCampaignTasks(patch.tasks, existing.tasks);
  if (patch.referralRewardAmount !== undefined) updateValues.referralRewardAmount = patch.referralRewardAmount;
  if (patch.referralRewardDetails !== undefined) updateValues.referralRewardDetails = patch.referralRewardDetails;
  if (patch.tokenDistributionDetails !== undefined) updateValues.tokenDistributionDetails = patch.tokenDistributionDetails;
  if (patch.gasPayer !== undefined) updateValues.gasPayer = patch.gasPayer;

  const updated = await db.transaction(async (tx) => {
    const [saved] = await tx.update(projectCampaigns).set(updateValues).where(and(
      eq(projectCampaigns.id, existing.id),
      sql`${projectCampaigns.updatedAt} >= ${existing.updatedAt} AND ${projectCampaigns.updatedAt} < ${new Date(existing.updatedAt.getTime() + 1)}`,
    )).returning();
    if (!saved) return null;
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: "campaign_admin_updated",
      targetId: existing.id,
    });
    return saved;
  });
  if (!updated) throw new HttpError(409, "CAMPAIGN_UPDATE_CONFLICT", "The campaign changed while it was being edited. Refresh and try again.");
  res.json(AdminUpdateProjectCampaignResponse.parse(campaignRecord(updated)));
});

router.post("/admin/project-desk/campaigns/:campaignId/review", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const params = ReviewProjectCampaignParams.safeParse(req.params);
  const parsed = ReviewProjectCampaignBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "Campaign configuration not found.");
  if (!parsed.success) throw new HttpError(400, "INVALID_CAMPAIGN_REVIEW", "Choose whether to approve or reject the campaign.");
  const reason = parsed.data.decision === "reject" ? requireRejectionReason(parsed.data.reason) : parsed.data.reason?.trim() || null;
  const [campaign] = await db.select().from(projectCampaigns).where(eq(projectCampaigns.id, params.data.campaignId)).limit(1);
  if (!campaign) throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "Campaign configuration not found.");
  if (campaign.isOfficial || !campaign.projectId) {
    throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "Manage the official ALC campaign in its separate Admin section.");
  }
  if (campaign.status !== "review_pending") throw new HttpError(409, "CAMPAIGN_NOT_PENDING", "Only a submitted campaign can be reviewed.");
  if (parsed.data.decision === "approve" && campaign.airdropType !== "testnet" && campaign.airdropType !== "mainnet") {
    throw new HttpError(409, "CAMPAIGN_TYPE_REQUIRED", "Set this campaign as Testnet or Mainnet before approval.");
  }
  const [funding] = await db.select().from(campaignFundingMonitor)
    .where(eq(campaignFundingMonitor.campaignId, campaign.id))
    .limit(1);
  if (parsed.data.decision === "approve" && funding?.completedAt && funding.balanceStatus !== "connected") {
    throw new HttpError(409, "CAMPAIGN_FUNDING_NOT_RESTORED", "This campaign exhausted its funding. A live balance check must confirm enough tokens before Admin can re-enable it.");
  }
  const updatedAt = new Date(Math.max(Date.now(), campaign.updatedAt.getTime() + 1));
  const updated = await db.transaction(async (tx) => {
    let displayOrder = campaign.displayOrder;
    if (parsed.data.decision === "approve" && !campaign.publishedSnapshot) {
      const [sortSettings] = await tx.select({ campaignSortMode: platformSettings.campaignSortMode })
        .from(platformSettings)
        .limit(1);
      if (sortSettings?.campaignSortMode === "manual") {
        const [lastOrder] = await tx.select({
          value: sql<number>`coalesce(max(${projectCampaigns.displayOrder}), -1)`,
        }).from(projectCampaigns)
          .where(isNotNull(projectCampaigns.publishedSnapshot));
        displayOrder = Number(lastOrder?.value ?? -1) + 1;
      }
    }
    const [saved] = await tx.update(projectCampaigns).set(parsed.data.decision === "approve" ? {
      status: "approved",
      isEnabled: funding?.completedAt ? false : true,
      reviewReason: null,
      reviewedBy: admin.clerkUserId,
      reviewedAt: updatedAt,
      publishedSnapshot: campaignSnapshot(campaign),
      displayOrder,
      updatedAt,
    } : {
      status: "rejected",
      isEnabled: campaign.publishedSnapshot ? campaign.isEnabled : false,
      reviewReason: reason,
      reviewedBy: admin.clerkUserId,
      reviewedAt: updatedAt,
      updatedAt,
    }).where(and(
      eq(projectCampaigns.id, campaign.id),
      eq(projectCampaigns.status, "review_pending"),
      sql`${projectCampaigns.updatedAt} >= ${campaign.updatedAt} AND ${projectCampaigns.updatedAt} < ${new Date(campaign.updatedAt.getTime() + 1)}`,
    )).returning();
    if (!saved) return null;
    await tx.insert(inAppNotifications).values({
      clerkUserId: campaign.ownerUserId,
      subject: parsed.data.decision === "approve" ? "Campaign configuration approved" : "Campaign configuration needs changes",
      body: parsed.data.decision === "approve"
        ? `${campaign.name} has been approved for use with its project.`
        : `${campaign.name} was not approved. Reason: ${reason}`,
      kind: "service",
    });
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: parsed.data.decision === "approve" ? "campaign_approved" : "campaign_rejected",
      targetId: campaign.id,
    });
    return saved;
  });
  if (!updated) throw new HttpError(409, "CAMPAIGN_REVIEW_CONFLICT", "The campaign changed during review. Refresh and try again.");
  res.json(ReviewProjectCampaignResponse.parse(campaignRecord(updated)));
});

router.patch("/admin/project-desk/campaigns/:campaignId/controls", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const params = UpdateProjectCampaignControlsParams.safeParse(req.params);
  const parsed = UpdateProjectCampaignControlsBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "Campaign configuration not found.");
  if (!parsed.success || (parsed.data.isEnabled === undefined && parsed.data.isLocked === undefined)) {
    throw new HttpError(400, "INVALID_CAMPAIGN_CONTROLS", "Choose whether to enable, disable, lock or unlock the campaign.");
  }
  const [campaign] = await db.select().from(projectCampaigns).where(eq(projectCampaigns.id, params.data.campaignId)).limit(1);
  if (!campaign) throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "Campaign configuration not found.");
  if (campaign.isOfficial || !campaign.projectId) {
    throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "Manage the official ALC campaign in its separate Admin section.");
  }
  if (parsed.data.isEnabled === true && !campaign.publishedSnapshot) {
    throw new HttpError(409, "CAMPAIGN_NOT_APPROVED", "A campaign must be approved before it can be enabled.");
  }
  const [funding] = await db.select().from(campaignFundingMonitor)
    .where(eq(campaignFundingMonitor.campaignId, campaign.id))
    .limit(1);
  if (parsed.data.isEnabled === true && funding?.completedAt && funding.balanceStatus !== "connected") {
    throw new HttpError(409, "CAMPAIGN_FUNDING_NOT_RESTORED", "A live balance check must confirm enough tokens before this exhausted campaign can be enabled.");
  }
  const updatedAt = new Date(Math.max(Date.now(), campaign.updatedAt.getTime() + 1));
  const updated = await db.transaction(async (tx) => {
    const [saved] = await tx.update(projectCampaigns).set({ ...parsed.data, updatedAt })
      .where(and(
        eq(projectCampaigns.id, campaign.id),
        sql`${projectCampaigns.updatedAt} >= ${campaign.updatedAt} AND ${projectCampaigns.updatedAt} < ${new Date(campaign.updatedAt.getTime() + 1)}`,
      )).returning();
    if (!saved) return null;
    if (parsed.data.isEnabled === true && funding?.completedAt) {
      await tx.update(campaignFundingMonitor).set({ completedAt: null, updatedAt: new Date() })
        .where(eq(campaignFundingMonitor.campaignId, campaign.id));
    }
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: "campaign_controls_updated",
      targetId: campaign.id,
    });
    return saved;
  });
  if (!updated) throw new HttpError(409, "CAMPAIGN_CONTROL_CONFLICT", "The campaign changed while controls were being updated. Refresh and try again.");
  res.json(UpdateProjectCampaignControlsResponse.parse(campaignRecord(updated)));
});

export default router;
