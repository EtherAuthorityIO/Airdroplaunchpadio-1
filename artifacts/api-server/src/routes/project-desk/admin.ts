import { Router, type IRouter } from "express";
import { and, desc, eq, inArray, isNotNull, isNull, max, sql } from "drizzle-orm";
import {
  AdminUpdateProjectBody,
  AdminUpdateProjectParams,
  AdminUpdateProjectResponse,
  AdminUpdateProjectCampaignBody,
  AdminUpdateProjectCampaignParams,
  AdminUpdateProjectCampaignResponse,
  ArchiveProjectParams,
  ArchiveProjectResponse,
  DecideProjectOwnerRequestBody,
  DecideProjectOwnerRequestParams,
  DecideProjectOwnerRequestResponse,
  ListAdminProjectCampaignsResponse,
  ListAdminProjectOwnerRequestsResponse,
  ListAdminProjectsResponse,
  GetAdminProjectListingSettingsResponse,
  ListProjectRevisionHistoryParams,
  ListProjectRevisionHistoryResponse,
  ReviewProjectBody,
  ReviewProjectParams,
  ReviewProjectResponse,
  UpdateProjectListingSettingsBody,
  UpdateProjectListingSettingsResponse,
  UpdateProjectManagementBody,
  UpdateProjectManagementParams,
  UpdateProjectManagementResponse,
  UpdateProjectReviewStageBody,
  UpdateProjectReviewStageParams,
  UpdateProjectReviewStageResponse,
  ReviewProjectCampaignBody,
  ReviewProjectCampaignParams,
  ReviewProjectCampaignResponse,
  UpdateProjectCampaignControlsBody,
  UpdateProjectCampaignControlsParams,
  UpdateProjectCampaignControlsResponse,
} from "@workspace/api-zod";
import {
  adminActivity,
  appUsers,
  campaignFundingMonitor,
  campaignTaskCompletions,
  communityVotingCampaigns,
  db,
  dashboardAnnouncements,
  inAppNotifications,
  platformSettings,
  projectCampaigns,
  projectOwnerRequests,
  projectRevisionHistory,
  projectStatusHistory,
  projects,
} from "@workspace/db";
import { campaignRecord, campaignSnapshot, isCompleteProject, isValidCampaignTimezone, projectAssetPath, projectImagePathsValid, projectInputFromRow, projectRecord, projectSnapshot, resolvePublicProjectStatus } from "../../lib/project-desk";
import { isValidProjectImage, verifyProjectAssetPdf } from "../../lib/project-asset-storage";
import { requireAdmin } from "../../lib/authz";
import {
  campaignTaskIdsWithProtectedChanges,
  hasDuplicateCampaignTasks,
  hasDuplicateCampaignTaskIds,
  hasInvalidCampaignTaskLinks,
  normalizeCampaignTasks,
} from "../../lib/campaign-tasks";
import { getAdditionalNetworkForListing, getDiscoveryStatus, readDiscoverySettings } from "../../lib/discovery";
import { HttpError } from "../../middlewares/errors";
import { readProjectListingSettings } from "../../lib/project-listing-settings";
import { publicProjectCondition } from "../../lib/project-visibility";

const router: IRouter = Router();

async function projectRecordFor(project: typeof projects.$inferSelect) {
  const campaigns = await db.select({
    startsAt: projectCampaigns.startsAt,
    endsAt: projectCampaigns.endsAt,
    publishedSnapshot: projectCampaigns.publishedSnapshot,
    statusOverride: projectCampaigns.statusOverride,
    isEnabled: projectCampaigns.isEnabled,
  }).from(projectCampaigns).where(eq(projectCampaigns.projectId, project.id));
  return projectRecord(project, resolvePublicProjectStatus(project, campaigns));
}

async function projectRecordsFor(rows: typeof projects.$inferSelect[]) {
  if (!rows.length) return [];
  const campaigns = await db.select({
    projectId: projectCampaigns.projectId,
    startsAt: projectCampaigns.startsAt,
    endsAt: projectCampaigns.endsAt,
    publishedSnapshot: projectCampaigns.publishedSnapshot,
    statusOverride: projectCampaigns.statusOverride,
    isEnabled: projectCampaigns.isEnabled,
  }).from(projectCampaigns).where(inArray(projectCampaigns.projectId, rows.map(({ id }) => id)));
  const byProject = new Map<string, typeof campaigns>();
  for (const campaign of campaigns) {
    if (!campaign.projectId) continue;
    byProject.set(campaign.projectId, [...(byProject.get(campaign.projectId) ?? []), campaign]);
  }
  return rows.map((project) => projectRecord(project, resolvePublicProjectStatus(project, byProject.get(project.id) ?? [])));
}

function snapshotDate(value: unknown, fallback: Date): Date {
  if (typeof value !== "string") return fallback;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed) : fallback;
}

function requireRejectionReason(reason: string | null | undefined): string {
  const cleaned = reason?.trim() ?? "";
  if (!cleaned) throw new HttpError(400, "REVIEW_REASON_REQUIRED", "Add a reason for this review decision.");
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
    .where(isNull(projects.deletedAt))
    .orderBy(desc(projects.updatedAt))
    .limit(500);
  const records = await projectRecordsFor(rows.map(({ project }) => project));
  const recordById = new Map(records.map((record) => [record.id, record]));
  res.json(ListAdminProjectsResponse.parse({
    items: rows.map(({ project, ownerEmail }) => ({
      ...recordById.get(project.id)!,
      ownerEmail,
    })),
  }));
});

router.get("/admin/project-desk/listing-settings", async (req, res): Promise<void> => {
  await requireAdmin(req);
  res.json(GetAdminProjectListingSettingsResponse.parse(await readProjectListingSettings()));
});

router.put("/admin/project-desk/listing-settings", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const parsed = UpdateProjectListingSettingsBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, "INVALID_PROJECT_LISTING_SETTINGS", "Choose a document limit from 1–100 MB and valid required document types.");
  const [saved] = await db.insert(platformSettings).values({
    id: "primary",
    projectDocumentMaxBytes: parsed.data.maxDocumentSizeBytes,
    projectRequiredDocuments: parsed.data.requiredDocuments,
    updatedBy: admin.clerkUserId,
  }).onConflictDoUpdate({
    target: platformSettings.id,
    set: {
      projectDocumentMaxBytes: parsed.data.maxDocumentSizeBytes,
      projectRequiredDocuments: parsed.data.requiredDocuments,
      updatedBy: admin.clerkUserId,
      updatedAt: new Date(),
    },
  }).returning({
    maxDocumentSizeBytes: platformSettings.projectDocumentMaxBytes,
    requiredDocuments: platformSettings.projectRequiredDocuments,
  });
  await db.insert(adminActivity).values({
    actorUserId: admin.clerkUserId,
    action: "project_listing_settings_updated",
    targetId: "primary",
  });
  res.json(UpdateProjectListingSettingsResponse.parse(saved));
});

router.patch("/admin/project-desk/projects/:projectId/review-stage", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const params = UpdateProjectReviewStageParams.safeParse(req.params);
  const parsed = UpdateProjectReviewStageBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  if (!parsed.success) throw new HttpError(400, "INVALID_PROJECT_REVIEW_STAGE", "Move a newly submitted project into verification.");
  const [project] = await db.select().from(projects).where(and(
    eq(projects.id, params.data.projectId),
    isNull(projects.deletedAt),
  )).limit(1);
  if (!project) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  if (project.status !== "review_pending" || project.reviewStage !== "submitted") {
    throw new HttpError(409, "PROJECT_NOT_AWAITING_VERIFICATION", "Only a new submission can enter active verification.");
  }
  const [updated] = await db.update(projects).set({
    reviewStage: parsed.data.reviewStage,
    updatedAt: new Date(),
  }).where(and(
    eq(projects.id, project.id),
    eq(projects.version, project.version),
    eq(projects.status, "review_pending"),
    eq(projects.reviewStage, "submitted"),
  )).returning();
  if (!updated) throw new HttpError(409, "PROJECT_REVIEW_CONFLICT", "The project changed while verification started. Refresh and try again.");
  await db.insert(inAppNotifications).values({
    clerkUserId: project.ownerUserId,
    subject: "Project verification started",
    body: `${project.name} is now under active verification.`,
    kind: "service",
  });
  await db.insert(adminActivity).values({
    actorUserId: admin.clerkUserId,
    action: "project_verification_started",
    targetId: project.id,
  });
  res.json(UpdateProjectReviewStageResponse.parse(await projectRecordFor(updated)));
});

router.get("/admin/project-desk/projects/:projectId/history", async (req, res): Promise<void> => {
  await requireAdmin(req);
  const params = ListProjectRevisionHistoryParams.safeParse(req.params);
  if (!params.success) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  const [project] = await db.select({ id: projects.id }).from(projects).where(and(
    eq(projects.id, params.data.projectId),
    isNull(projects.deletedAt),
  )).limit(1);
  if (!project) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  const items = await db.select({
    id: projectRevisionHistory.id,
    projectId: projectRevisionHistory.projectId,
    version: projectRevisionHistory.version,
    reason: projectRevisionHistory.reason,
    beforeSnapshot: projectRevisionHistory.beforeSnapshot,
    afterSnapshot: projectRevisionHistory.afterSnapshot,
    actorEmail: appUsers.email,
    createdAt: projectRevisionHistory.createdAt,
  }).from(projectRevisionHistory)
    .leftJoin(appUsers, eq(projectRevisionHistory.actorUserId, appUsers.clerkUserId))
    .where(eq(projectRevisionHistory.projectId, project.id))
    .orderBy(desc(projectRevisionHistory.version))
    .limit(100);
  res.json(ListProjectRevisionHistoryResponse.parse({
    items: items.map((item) => ({ ...item, createdAt: item.createdAt.toISOString() })),
  }));
});

router.patch("/admin/project-desk/projects/:projectId", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const params = AdminUpdateProjectParams.safeParse(req.params);
  const parsed = AdminUpdateProjectBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  if (!parsed.success) throw new HttpError(400, "INVALID_PROJECT", "Complete the required project fields.");
  const discoverySettings = await readDiscoverySettings();
  const requestedNetwork = parsed.data.network.trim();
  const network = requestedNetwork ? getAdditionalNetworkForListing(requestedNetwork, discoverySettings.additionalNetworks) : null;
  if (requestedNetwork && !network) throw new HttpError(400, "UNSUPPORTED_BLOCKCHAIN_NETWORK", "Choose one of the supported blockchain networks.");
  if (!projectAssetPath(params.data.projectId, parsed.data.logoPath)
    || !projectAssetPath(params.data.projectId, parsed.data.bannerPath)
    || !projectAssetPath(params.data.projectId, parsed.data.tokenLogoPath)
    || !projectImagePathsValid(params.data.projectId, parsed.data.projectImages)
    || (parsed.data.projectDocuments ?? []).some((document) => !document.objectPath || !projectAssetPath(params.data.projectId, document.objectPath))) {
    throw new HttpError(400, "INVALID_PROJECT_ASSET", "Project images must use this project's private storage.");
  }
  const category = parsed.data.category?.trim() || null;
  if (category && discoverySettings.categories.length > 0
    && !discoverySettings.categories.some((option) => option.toLocaleLowerCase() === category.toLocaleLowerCase())) {
    throw new HttpError(400, "INVALID_PROJECT_CATEGORY", "Choose a project category configured by Admin.");
  }
  const [existing] = await db.select().from(projects).where(and(
    eq(projects.id, params.data.projectId),
    isNull(projects.deletedAt),
  )).limit(1);
  if (!existing) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  const projectDocuments = parsed.data.projectDocuments
    ? parsed.data.projectDocuments.map((document) => {
      if (!document.objectPath) throw new HttpError(400, "INVALID_PROJECT_ASSET", "Each saved project PDF must include its private storage path.");
      return {
        id: document.id,
        fileName: document.fileName,
        objectPath: document.objectPath,
        size: document.size,
        role: document.role ?? "other",
      };
    })
    : existing.projectDocuments;
  const next = {
    ...parsed.data,
    network: network?.name ?? "",
    companyName: parsed.data.companyName?.trim() || null,
    companyRegistrationCountry: parsed.data.companyRegistrationCountry?.trim() || null,
    companyRegistrationNumber: parsed.data.companyRegistrationNumber?.trim() || null,
    companyWebsite: parsed.data.companyWebsite?.trim() || null,
    companyProfile: parsed.data.companyProfile?.trim() || null,
    category,
    projectType: parsed.data.projectType?.trim() || null,
    projectLaunchInfo: parsed.data.projectLaunchInfo?.trim() || null,
    aboutProject: parsed.data.aboutProject?.trim() || null,
    projectVision: parsed.data.projectVision?.trim() || null,
    projectMission: parsed.data.projectMission?.trim() || null,
    problemBeingSolved: parsed.data.problemBeingSolved?.trim() || null,
    projectSolution: parsed.data.projectSolution?.trim() || null,
    mainFeatures: parsed.data.mainFeatures?.trim() || null,
    productUtility: parsed.data.productUtility?.trim() || null,
    ecosystemInformation: parsed.data.ecosystemInformation?.trim() || null,
    developmentStage: parsed.data.developmentStage?.trim() || null,
    targetAudience: parsed.data.targetAudience?.trim() || null,
    logoPath: parsed.data.logoPath ?? null,
    bannerPath: parsed.data.bannerPath ?? null,
    tokenLogoPath: parsed.data.tokenLogoPath ?? null,
    projectImages: parsed.data.projectImages ?? [],
    projectDocuments,
    tokenDeployed: parsed.data.tokenDeployed ?? existing.tokenDeployed,
    tokenTotalSupply: parsed.data.tokenTotalSupply?.trim() || null,
    tokenUtility: parsed.data.tokenUtility?.trim() || null,
    tokenDistribution: parsed.data.tokenDistribution?.trim() || null,
    tokenLaunchInfo: parsed.data.tokenLaunchInfo?.trim() || null,
    tokenContractAddress: parsed.data.tokenContractAddress === undefined
      ? existing.tokenContractAddress
      : parsed.data.tokenContractAddress?.trim() || null,
    documentationUrl: parsed.data.documentationUrl?.trim() || null,
    additionalInformation: parsed.data.additionalInformation ?? null,
  };
  const nextVersion = existing.version + 1;
  const updated = await db.transaction(async (tx) => {
    const [saved] = await tx.update(projects).set({
      ...next,
      status: existing.status,
      reviewReason: existing.status === "approved" ? null : existing.reviewReason,
      submittedAt: existing.submittedAt,
      version: nextVersion,
      approvedVersion: existing.status === "approved" ? nextVersion : existing.approvedVersion,
      publishedSnapshot: existing.status === "approved"
        ? projectInputFromRow({ ...existing, ...next, version: nextVersion })
        : existing.publishedSnapshot,
      updatedAt: new Date(),
    }).where(and(
      eq(projects.id, existing.id),
      eq(projects.version, existing.version),
      eq(projects.status, existing.status),
    )).returning();
    if (!saved) return null;
    await tx.insert(projectRevisionHistory).values({
      projectId: existing.id,
      actorUserId: admin.clerkUserId,
      version: nextVersion,
      reason: "Admin edited the project listing.",
      beforeSnapshot: projectInputFromRow(existing),
      afterSnapshot: projectInputFromRow(saved),
    });
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: "project_admin_updated",
      targetId: existing.id,
    });
    return saved;
  });
  if (!updated) throw new HttpError(409, "PROJECT_UPDATE_CONFLICT", "The project changed while it was being edited. Refresh and try again.");
  res.json(AdminUpdateProjectResponse.parse(await projectRecordFor(updated)));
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
  if (project.status !== "review_pending" && project.status !== "changes_requested") {
    throw new HttpError(409, "PROJECT_NOT_PENDING", "Only a submitted project can be reviewed.");
  }
  if (parsed.data.decision === "approve" && (!project.logoPath || !project.bannerPath)) {
    throw new HttpError(409, "PROJECT_INCOMPLETE", "The project needs both logo and banner before approval.");
  }
  const listingSettings = await readProjectListingSettings();
  if (parsed.data.decision === "approve" && !isCompleteProject(project, listingSettings.requiredDocuments)) {
    throw new HttpError(409, "PROJECT_INCOMPLETE", "Add the configured required documents, official links, owner contact details, and project information before approval.");
  }
  if (parsed.data.decision === "approve") {
    const mediaValid = await Promise.all([
      isValidProjectImage(project.logoPath, project.id),
      isValidProjectImage(project.bannerPath, project.id),
      ...(project.tokenLogoPath ? [isValidProjectImage(project.tokenLogoPath, project.id)] : []),
      ...project.projectImages.map((imagePath) => isValidProjectImage(imagePath, project.id)),
      ...project.projectDocuments.map((document) => verifyProjectAssetPdf(document.objectPath, project.id, document.size, listingSettings.maxDocumentSizeBytes).then(() => true)),
    ]);
    if (mediaValid.some((valid) => !valid)) {
      throw new HttpError(409, "PROJECT_IMAGES_INVALID", "Upload valid project images and PDF documents before approving.");
    }
  }
  const updatedAt = new Date(Math.max(Date.now(), project.updatedAt.getTime() + 1));
  const updated = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('project_management_project_ranking'))`);
    let initialRank = project.displayOrder;
    if (parsed.data.decision === "approve" && initialRank < 1) {
      const [rankRow] = await tx.select({ value: max(projects.displayOrder) }).from(projects).where(and(
        publicProjectCondition(),
      ));
      initialRank = Number(rankRow?.value ?? 0) + 1;
    }
    const [saved] = await tx.update(projects).set(parsed.data.decision === "approve" ? {
      status: "approved",
      isEnabled: true,
      isPubliclyVisible: true,
      displayOrder: initialRank,
      reviewReason: null,
      reviewedBy: admin.clerkUserId,
      reviewedAt: updatedAt,
      publishedSnapshot: projectSnapshot(project),
      approvedVersion: project.version,
      updatedAt,
    } : {
      status: parsed.data.decision === "request_changes" ? "changes_requested" : "rejected",
      isEnabled: project.publishedSnapshot ? project.isEnabled : false,
      reviewReason: reason,
      reviewedBy: admin.clerkUserId,
      reviewedAt: updatedAt,
      updatedAt,
    }).where(and(
      eq(projects.id, project.id),
      inArray(projects.status, ["review_pending", "changes_requested"]),
      eq(projects.version, project.version),
    )).returning();
    if (!saved) return null;
    await tx.insert(inAppNotifications).values({
      clerkUserId: project.ownerUserId,
      subject: parsed.data.decision === "approve"
        ? "Project listing approved"
        : parsed.data.decision === "request_changes"
          ? "Project listing needs changes"
          : "Project listing not approved",
      body: parsed.data.decision === "approve"
        ? `${project.name} has been approved and is eligible for public visibility.`
        : parsed.data.decision === "request_changes"
          ? `${project.name} needs changes before approval. Admin notes: ${reason}`
          : `${project.name} was not approved. Reason: ${reason}`,
      kind: "service",
    });
    if (parsed.data.decision === "approve" && !project.publishedSnapshot) {
      const [announcement] = await tx.insert(dashboardAnnouncements).values({
        createdBy: admin.clerkUserId,
        subject: `New project approved: ${project.name}`,
        body: `${project.name} has been approved and is now available in the public project directory. View the listing at /project/${project.id}.`,
        status: "published",
        publishedAt: updatedAt,
        updatedAt,
      }).returning();
      if (announcement) {
        const recipients = await tx.select({ clerkUserId: appUsers.clerkUserId })
          .from(appUsers)
          .where(eq(appUsers.status, "active"))
          .orderBy(appUsers.createdAt);
        for (let offset = 0; offset < recipients.length; offset += 500) {
          const batch = recipients.slice(offset, offset + 500);
          await tx.insert(inAppNotifications).values(batch.map((recipient) => ({
            clerkUserId: recipient.clerkUserId,
            announcementId: announcement.id,
            subject: announcement.subject,
            body: announcement.body,
            kind: "announcement",
          }))).onConflictDoNothing({
            target: [inAppNotifications.announcementId, inAppNotifications.clerkUserId],
          });
        }
      }
    }
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: parsed.data.decision === "approve"
        ? "project_approved"
        : parsed.data.decision === "request_changes"
          ? "project_changes_requested"
          : "project_rejected",
      targetId: project.id,
    });
    return saved;
  });
  if (!updated) throw new HttpError(409, "PROJECT_REVIEW_CONFLICT", "The project changed during review. Refresh and try again.");
  res.json(ReviewProjectResponse.parse(await projectRecordFor(updated)));
});

router.patch("/admin/project-desk/projects/:projectId/management", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const params = UpdateProjectManagementParams.safeParse(req.params);
  const parsed = UpdateProjectManagementBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  if (!parsed.success) throw new HttpError(400, "INVALID_PROJECT_MANAGEMENT", "Choose a public status, reason if inactive, and rank.");
  if (parsed.data.projectStatusOverride === "inactive" && !parsed.data.inactiveReason?.trim()) {
    throw new HttpError(400, "INACTIVE_REASON_REQUIRED", "Add a reason when marking a project inactive.");
  }
  const [project] = await db.select().from(projects).where(and(
    eq(projects.id, params.data.projectId),
    publicProjectCondition(),
  )).limit(1);
  if (!project) throw new HttpError(404, "APPROVED_PROJECT_NOT_FOUND", "Only a published project can be placed in a public status.");

  const updatedAt = new Date(Math.max(Date.now(), project.updatedAt.getTime() + 1));
  const saved = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('project_management_project_ranking'))`);
    const [current] = await tx.select().from(projects).where(and(
      eq(projects.id, project.id),
      eq(projects.version, project.version),
      sql`${projects.updatedAt} >= ${project.updatedAt} AND ${projects.updatedAt} < ${new Date(project.updatedAt.getTime() + 1)}`,
      isNull(projects.deletedAt),
    )).limit(1);
    if (!current) return null;
    const allProjects = await tx.select().from(projects).where(and(
      publicProjectCondition(),
    ));
    const ids = allProjects.map(({ id }) => id);
    const campaigns = ids.length ? await tx.select({
      projectId: projectCampaigns.projectId,
      startsAt: projectCampaigns.startsAt,
      endsAt: projectCampaigns.endsAt,
      publishedSnapshot: projectCampaigns.publishedSnapshot,
      statusOverride: projectCampaigns.statusOverride,
      isEnabled: projectCampaigns.isEnabled,
    }).from(projectCampaigns).where(inArray(projectCampaigns.projectId, ids)) : [];
    const byProject = new Map<string, typeof campaigns>();
    for (const campaign of campaigns) {
      if (!campaign.projectId) continue;
      byProject.set(campaign.projectId, [...(byProject.get(campaign.projectId) ?? []), campaign]);
    }
    const previousStatus = resolvePublicProjectStatus(
      current,
      byProject.get(current.id) ?? [],
    );
    const nextProject = {
      ...current,
      projectStatusOverride: parsed.data.projectStatusOverride,
      inactiveReason: parsed.data.projectStatusOverride === "inactive" ? parsed.data.inactiveReason?.trim() ?? null : null,
    };
    const nextStatus = resolvePublicProjectStatus(nextProject, byProject.get(current.id) ?? []);
    const statusOverrideChanged = current.projectStatusOverride !== parsed.data.projectStatusOverride;
    const statusChangeReason = parsed.data.statusChangeReason?.trim() || null;
    if (statusOverrideChanged && !statusChangeReason) {
      throw new HttpError(400, "PROJECT_STATUS_REASON_REQUIRED", "Add a reason for every manual project status change.");
    }
    if (nextStatus === "running") {
      const [votingCampaign] = await tx.select({
        status: communityVotingCampaigns.status,
        contractConfigTxHash: communityVotingCampaigns.contractConfigTxHash,
        finalizedAt: communityVotingCampaigns.finalizedAt,
        finalResult: communityVotingCampaigns.finalResult,
      }).from(communityVotingCampaigns).where(eq(communityVotingCampaigns.projectId, current.id)).limit(1);
      const votingApprovalRequired = Boolean(votingCampaign && (
        votingCampaign.status === "approved"
        || votingCampaign.status === "rejected"
        || votingCampaign.contractConfigTxHash
        || votingCampaign.finalizedAt
        || votingCampaign.finalResult
      ));
      if (votingApprovalRequired && (
        !votingCampaign?.finalizedAt
        || votingCampaign.finalResult !== "approved"
      )) {
        throw new HttpError(409, "COMMUNITY_VOTING_APPROVAL_REQUIRED", "This project cannot move to Running until its configured E-Voting campaign is finalized with an approved result.");
      }
    }
    const categories = new Map<"upcoming" | "running" | "inactive" | "completed", typeof allProjects>();
    for (const key of ["upcoming", "running", "inactive", "completed"] as const) categories.set(key, []);
    for (const item of allProjects) {
      const effective = item.id === current.id ? nextProject : item;
      const category = resolvePublicProjectStatus(effective, byProject.get(item.id) ?? []);
      categories.get(category)?.push(item);
    }
    const oldCategory = categories.get(previousStatus)!;
    const remainingOld = oldCategory.filter((item) => item.id !== current.id);
    if (previousStatus !== nextStatus) {
      const orderedOld = remainingOld.sort((a, b) => a.displayOrder - b.displayOrder || a.createdAt.getTime() - b.createdAt.getTime());
      for (const [index, item] of orderedOld.entries()) {
        await tx.update(projects).set({ displayOrder: index + 1 }).where(eq(projects.id, item.id));
      }
    }
    const destination = (categories.get(nextStatus) ?? [])
      .filter((item) => item.id !== current.id)
      .sort((a, b) => a.displayOrder - b.displayOrder || a.createdAt.getTime() - b.createdAt.getTime());
    const insertionIndex = Math.min(parsed.data.displayOrder - 1, destination.length);
    destination.splice(insertionIndex, 0, current);
    let updatedProject: typeof projects.$inferSelect | undefined;
    for (const [index, item] of destination.entries()) {
      const rank = index + 1;
      if (item.id === current.id) {
        [updatedProject] = await tx.update(projects).set({
          projectStatusOverride: parsed.data.projectStatusOverride,
          inactiveReason: nextProject.inactiveReason,
          displayOrder: rank,
          updatedAt,
        }).where(and(
          eq(projects.id, current.id),
          eq(projects.version, current.version),
          sql`${projects.updatedAt} >= ${current.updatedAt} AND ${projects.updatedAt} < ${new Date(current.updatedAt.getTime() + 1)}`,
          isNull(projects.deletedAt),
        )).returning();
      } else if (item.displayOrder !== rank) {
        await tx.update(projects).set({ displayOrder: rank, updatedAt }).where(eq(projects.id, item.id));
      }
    }
    if (!updatedProject) return null;
    if (previousStatus !== nextStatus || statusOverrideChanged) {
      await tx.insert(projectStatusHistory).values({
        projectId: current.id,
        previousStatus,
        nextStatus,
        reason: statusChangeReason,
        actorUserId: admin.clerkUserId,
      });
    }
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: previousStatus !== nextStatus ? "project_status_updated" : "project_rank_updated",
      targetId: current.id,
    });
    return updatedProject;
  });
  if (!saved) throw new HttpError(409, "PROJECT_MANAGEMENT_CONFLICT", "The project changed while its status or rank was being saved. Refresh and try again.");
  res.json(UpdateProjectManagementResponse.parse(await projectRecordFor(saved)));
});

router.get("/admin/project-desk/projects/:projectId/status-history", async (req, res): Promise<void> => {
  await requireAdmin(req);
  const projectId = req.params.projectId;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(projectId)) {
    throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  }
  const [project] = await db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!project) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  const items = await db.select({
    id: projectStatusHistory.id,
    previousStatus: projectStatusHistory.previousStatus,
    nextStatus: projectStatusHistory.nextStatus,
    reason: projectStatusHistory.reason,
    adminUserId: projectStatusHistory.actorUserId,
    createdAt: projectStatusHistory.createdAt,
  }).from(projectStatusHistory)
    .where(eq(projectStatusHistory.projectId, projectId))
    .orderBy(desc(projectStatusHistory.createdAt))
    .limit(100);
  res.json({ items });
});

router.delete("/admin/project-desk/projects/:projectId/management", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const params = ArchiveProjectParams.safeParse(req.params);
  if (!params.success) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  const [project] = await db.select().from(projects).where(and(
    eq(projects.id, params.data.projectId),
    isNull(projects.deletedAt),
  )).limit(1);
  if (!project) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  const archivedAt = new Date(Math.max(Date.now(), project.updatedAt.getTime() + 1));
  const [updated] = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('project_management_project_ranking'))`);
    const approvedRows = await tx.select().from(projects).where(and(
      publicProjectCondition(),
    ));
    const campaignRows = approvedRows.length ? await tx.select({
      projectId: projectCampaigns.projectId,
      startsAt: projectCampaigns.startsAt,
      endsAt: projectCampaigns.endsAt,
      publishedSnapshot: projectCampaigns.publishedSnapshot,
      statusOverride: projectCampaigns.statusOverride,
      isEnabled: projectCampaigns.isEnabled,
    }).from(projectCampaigns).where(inArray(projectCampaigns.projectId, approvedRows.map(({ id }) => id))) : [];
    const byProject = new Map<string, typeof campaignRows>();
    for (const campaign of campaignRows) {
      if (!campaign.projectId) continue;
      byProject.set(campaign.projectId, [...(byProject.get(campaign.projectId) ?? []), campaign]);
    }
    const previousStatus = resolvePublicProjectStatus(project, byProject.get(project.id) ?? []);
    const result = await tx.update(projects).set({
      deletedAt: archivedAt,
      isEnabled: false,
      isPubliclyVisible: false,
      updatedAt: archivedAt,
    }).where(and(
      eq(projects.id, project.id),
      eq(projects.version, project.version),
      sql`${projects.updatedAt} >= ${project.updatedAt} AND ${projects.updatedAt} < ${new Date(project.updatedAt.getTime() + 1)}`,
      isNull(projects.deletedAt),
    )).returning({ id: projects.id, deletedAt: projects.deletedAt });
    if (!result.length) return [];
    const remaining = approvedRows
      .filter((item) => item.id !== project.id && resolvePublicProjectStatus(item, byProject.get(item.id) ?? []) === previousStatus)
      .sort((a, b) => a.displayOrder - b.displayOrder || a.createdAt.getTime() - b.createdAt.getTime());
    for (const [index, item] of remaining.entries()) {
      if (item.displayOrder !== index + 1) {
        await tx.update(projects).set({ displayOrder: index + 1 }).where(eq(projects.id, item.id));
      }
    }
    await tx.insert(projectStatusHistory).values({
      projectId: project.id,
      previousStatus,
      nextStatus: "deleted",
      reason: "Project removed by Admin; related records retained for audit and history.",
      actorUserId: admin.clerkUserId,
    });
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: "project_archived",
      targetId: project.id,
    });
    return result;
  });
  if (!updated) throw new HttpError(409, "PROJECT_ARCHIVE_CONFLICT", "The project changed while it was being removed. Refresh and try again.");
  res.json(ArchiveProjectResponse.parse({
    projectId: updated.id,
    archivedAt: updated.deletedAt?.toISOString(),
    archived: true,
  }));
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
  if (patch.timezone !== undefined && !isValidCampaignTimezone(patch.timezone)) {
    throw new HttpError(400, "INVALID_CAMPAIGN_TIMEZONE", "Use a valid IANA timezone, such as UTC or Europe/London.");
  }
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
    if (hasDuplicateCampaignTasks(patch.tasks, existing.tasks)) {
      throw new HttpError(400, "DUPLICATE_CAMPAIGN_TASK", "Each campaign task must have a distinct platform, task name, or link.");
    }
    if (hasInvalidCampaignTaskLinks(patch.tasks, existing.tasks)) {
      throw new HttpError(400, "CAMPAIGN_TASK_LINK_REQUIRED", "Add a valid HTTP or HTTPS link to each new campaign task.");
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
  if (patch.promotionTarget !== undefined) updateValues.promotionTarget = patch.promotionTarget;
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
  if (parsed.data.decision === "approve" && campaign.gasPayer !== "user") {
    throw new HttpError(409, "CAMPAIGN_GAS_PAYER_UNSUPPORTED", "The owner-sponsored gas model is not enabled. The Project Desk must update this campaign to participant-paid gas before approval.");
  }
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
  if (parsed.data.isEnabled === true && campaign.publishedSnapshot?.gasPayer !== "user") {
    throw new HttpError(409, "CAMPAIGN_GAS_PAYER_UNSUPPORTED", "This campaign uses an unsupported owner-sponsored gas model. Update and reapprove it before enabling.");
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
