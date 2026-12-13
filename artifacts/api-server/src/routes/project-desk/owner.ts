import { Router, type IRouter } from "express";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  EstimateCampaignGasFundingBody,
  EstimateCampaignGasFundingResponse,
  GetCampaignFundingParams,
  GetCampaignFundingResponse,
  CreateProjectBody,
  CreateProjectCampaignBody,
  CreateProjectCampaignParams,
  CreateProjectCampaignResponse,
  CreateProjectResponse,
  GetMyProjectParams,
  GetMyProjectResponse,
  GetProjectOwnerAccessResponse,
  GetProjectListingSettingsResponse,
  ListMyProjectCampaignsParams,
  ListMyProjectCampaignsResponse,
  ListMyProjectsResponse,
  RequestProjectAssetUploadUrlBody,
  RequestProjectAssetUploadUrlParams,
  RequestProjectAssetUploadUrlResponse,
  RequestProjectOwnerAccessBody,
  RequestProjectOwnerAccessResponse,
  SubmitProjectCampaignForReviewBody,
  SubmitProjectCampaignForReviewParams,
  SubmitProjectCampaignForReviewResponse,
  SubmitProjectForReviewParams,
  SubmitProjectForReviewResponse,
  UpdateMyProjectBody,
  UpdateMyProjectParams,
  UpdateMyProjectResponse,
  UpdateProjectCampaignBody,
  UpdateProjectCampaignParams,
  UpdateProjectCampaignResponse,
} from "@workspace/api-zod";
import {
  adminActivity,
  appUsers,
  db,
  inAppNotifications,
  campaignFundingMonitor,
  campaignClaimAttempts,
  campaignClaimTaskItems,
  campaignReferralRewards,
  campaignTaskCompletions,
  projectCampaigns,
  projectOwnerRequests,
  projectPayments,
  projects,
} from "@workspace/db";
import { requireAccount } from "../../lib/authz";
import { hasProjectDeskAccess } from "../../lib/panel-access";
import {
  campaignRecord,
  isCompleteProject,
  isValidCampaignTimezone,
  ownerRequestRecord,
  projectAssetPath,
  projectImagePathsValid,
  projectRecord,
  resolvePublicProjectStatus,
} from "../../lib/project-desk";
import {
  hasDuplicateCampaignTasks,
  hasInvalidCampaignTaskLinks,
  normalizeCampaignTasks,
  publishedCampaignTasks,
  sumTokenAmounts,
} from "../../lib/campaign-tasks";
import { calculateCampaignFunding } from "../../lib/campaign-funding";
import {
  CampaignGasEstimateUnavailable,
  estimateCampaignGas,
} from "../../lib/campaign-gas-estimate";
import { getAdditionalNetworkForListing, readDiscoverySettings } from "../../lib/discovery";
import {
  createProjectAssetUpload,
  isValidProjectImage,
  isValidProjectImageMetadata,
  isValidProjectPdfMetadata,
  verifyProjectAssetPdf,
} from "../../lib/project-asset-storage";
import { HttpError } from "../../middlewares/errors";
import { readProjectListingSettings } from "../../lib/project-listing-settings";

const router: IRouter = Router();

async function requireProjectDesk(req: Parameters<typeof requireAccount>[0]) {
  const account = await requireAccount(req);
  if (!hasProjectDeskAccess(account)) {
    throw new HttpError(403, "PROJECT_OWNER_ACCESS_REQUIRED", "Admin approval is required before you can use Project Desk.");
  }
  return account;
}

function requiredProject(project: typeof projects.$inferSelect | undefined) {
  if (!project) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  return project;
}

function requiredCampaign(campaign: typeof projectCampaigns.$inferSelect | undefined) {
  if (!campaign) throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "Campaign configuration not found.");
  return campaign;
}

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

async function projectValues(
  input: ReturnType<typeof CreateProjectBody.parse>,
  existingProject?: typeof projects.$inferSelect,
) {
  const settings = await readDiscoverySettings();
  const requestedNetwork = input.network.trim();
  const network = requestedNetwork ? getAdditionalNetworkForListing(requestedNetwork, settings.additionalNetworks) : null;
  if (requestedNetwork && !network) throw new HttpError(400, "UNSUPPORTED_BLOCKCHAIN_NETWORK", "Choose one of the supported blockchain networks.");
  const category = input.category?.trim() || null;
  if (category && settings.categories.length > 0 && !settings.categories.some((option) => option.toLocaleLowerCase() === category.toLocaleLowerCase())) {
    throw new HttpError(400, "INVALID_PROJECT_CATEGORY", "Choose a project category configured by Admin.");
  }
  const projectDocuments = input.projectDocuments ?? existingProject?.projectDocuments ?? [];
  if (projectDocuments.some((document) => !document.objectPath)) {
    throw new HttpError(400, "INVALID_PROJECT_ASSET", "Each saved project PDF must include its private storage path.");
  }
  return {
    ...input,
    network: network?.name ?? "",
    companyName: input.companyName?.trim() || null,
    companyRegistrationCountry: input.companyRegistrationCountry?.trim() || null,
    companyRegistrationNumber: input.companyRegistrationNumber?.trim() || null,
    companyWebsite: input.companyWebsite?.trim() || null,
    companyProfile: input.companyProfile?.trim() || null,
    category,
    projectType: input.projectType?.trim() || null,
    projectLaunchInfo: input.projectLaunchInfo?.trim() || null,
    aboutProject: input.aboutProject?.trim() || null,
    projectVision: input.projectVision?.trim() || null,
    projectMission: input.projectMission?.trim() || null,
    problemBeingSolved: input.problemBeingSolved?.trim() || null,
    projectSolution: input.projectSolution?.trim() || null,
    mainFeatures: input.mainFeatures?.trim() || null,
    productUtility: input.productUtility?.trim() || null,
    ecosystemInformation: input.ecosystemInformation?.trim() || null,
    developmentStage: input.developmentStage?.trim() || null,
    targetAudience: input.targetAudience?.trim() || null,
    logoPath: input.logoPath ?? null,
    bannerPath: input.bannerPath ?? null,
    tokenLogoPath: input.tokenLogoPath ?? existingProject?.tokenLogoPath ?? null,
    projectImages: input.projectImages ?? [],
    projectDocuments: projectDocuments.map((document) => ({
      id: document.id,
      fileName: document.fileName,
      objectPath: document.objectPath!,
      size: document.size,
      role: document.role ?? "other",
    })),
    tokenDeployed: input.tokenDeployed ?? existingProject?.tokenDeployed ?? Boolean(input.tokenContractAddress?.trim()),
    tokenTotalSupply: input.tokenTotalSupply?.trim() || null,
    tokenUtility: input.tokenUtility?.trim() || null,
    tokenDistribution: input.tokenDistribution?.trim() || null,
    tokenLaunchInfo: input.tokenLaunchInfo?.trim() || null,
    tokenContractAddress: input.tokenContractAddress === undefined
      ? existingProject?.tokenContractAddress ?? null
      : input.tokenContractAddress?.trim() || null,
    documentationUrl: input.documentationUrl?.trim() || null,
    ownerRepresentativeName: input.ownerRepresentativeName?.trim() || null,
    ownerContactEmail: input.ownerContactEmail?.trim().toLowerCase() || null,
    ownerTelegramHandle: input.ownerTelegramHandle?.trim() || null,
    additionalInformation: input.additionalInformation ?? null,
  };
}

async function campaignValues(
  input: ReturnType<typeof CreateProjectCampaignBody.parse>,
  existingTasks: typeof projectCampaigns.$inferSelect["tasks"] = [],
) {
  if (hasDuplicateCampaignTasks(input.tasks, existingTasks)) {
    throw new HttpError(400, "DUPLICATE_CAMPAIGN_TASK", "Each campaign task must have a distinct platform, task name, or link.");
  }
  if (hasInvalidCampaignTaskLinks(input.tasks, existingTasks)) {
    throw new HttpError(400, "CAMPAIGN_TASK_LINK_REQUIRED", "Add a valid HTTP or HTTPS link to each new campaign task.");
  }
  const settings = await readDiscoverySettings();
  const network = getAdditionalNetworkForListing(input.network, settings.additionalNetworks);
  if (!network) throw new HttpError(400, "UNSUPPORTED_BLOCKCHAIN_NETWORK", "Choose one of the supported blockchain networks.");
  return {
    ...input,
    network: network.name,
    airdropType: input.airdropType ?? null,
    startsAt: new Date(input.startsAt),
    endsAt: new Date(input.endsAt),
    timezone: input.timezone?.trim() || null,
    campaignInstructions: input.campaignInstructions?.trim() || null,
    eligibilityConditions: input.eligibilityConditions?.trim() || null,
    participationLimit: input.participationLimit ?? null,
    campaignContractAddress: input.campaignContractAddress?.trim() || null,
    tasks: normalizeCampaignTasks(input.tasks, existingTasks),
    referralRewardAmount: input.referralRewardAmount,
    referralRewardDetails: input.referralRewardDetails ?? null,
    promotionTarget: input.promotionTarget,
  };
}

function validateProjectAssets(projectId: string, input: ReturnType<typeof CreateProjectBody.parse>): void {
  if (!projectAssetPath(projectId, input.logoPath)
    || !projectAssetPath(projectId, input.bannerPath)
    || !projectAssetPath(projectId, input.tokenLogoPath)
    || !projectImagePathsValid(projectId, input.projectImages)
    || (input.projectDocuments ?? []).some((document) => !document.objectPath || !projectAssetPath(projectId, document.objectPath))) {
    throw new HttpError(400, "INVALID_PROJECT_ASSET", "Project images must be uploaded to this project's private storage.");
  }
}

function validateCampaignDates(input: ReturnType<typeof CreateProjectCampaignBody.parse>): void {
  if (new Date(input.endsAt).getTime() <= new Date(input.startsAt).getTime()) {
    throw new HttpError(400, "INVALID_CAMPAIGN_DATES", "Campaign end time must be after its start time.");
  }
  if (!isValidCampaignTimezone(input.timezone)) {
    throw new HttpError(400, "INVALID_CAMPAIGN_TIMEZONE", "Use a valid IANA timezone, such as UTC or Europe/London.");
  }
}

router.get("/project-desk/owner-access", async (req, res): Promise<void> => {
  const account = await requireAccount(req);
  if (hasProjectDeskAccess(account)) {
    res.json(GetProjectOwnerAccessResponse.parse({
      status: "already_owner",
      requestId: null,
      message: null,
      reviewReason: null,
      createdAt: null,
      reviewedAt: null,
    }));
    return;
  }
  if (account.role === "admin") {
    res.json(GetProjectOwnerAccessResponse.parse({
      status: "admin_only",
      requestId: null,
      message: null,
      reviewReason: null,
      createdAt: null,
      reviewedAt: null,
    }));
    return;
  }
  const [request] = await db.select().from(projectOwnerRequests)
    .where(eq(projectOwnerRequests.applicantUserId, account.clerkUserId))
    .orderBy(desc(projectOwnerRequests.createdAt))
    .limit(1);
  res.json(GetProjectOwnerAccessResponse.parse(request
    ? ownerRequestRecord(request)
    : { status: "not_requested", requestId: null, message: null, reviewReason: null, createdAt: null, reviewedAt: null }));
});

router.post("/project-desk/owner-access", async (req, res): Promise<void> => {
  const account = await requireAccount(req);
  const parsed = RequestProjectOwnerAccessBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, "INVALID_OWNER_REQUEST", "Owner access request is invalid.");
  if (account.role !== "user") {
    throw new HttpError(409, "OWNER_ACCESS_ALREADY_GRANTED", "This account already has a privileged project role.");
  }
  if (!account.emailVerifiedAt) {
    throw new HttpError(403, "VERIFIED_EMAIL_REQUIRED", "Verify your email before requesting Project Desk access.");
  }
  const [pending] = await db.select().from(projectOwnerRequests)
    .where(and(
      eq(projectOwnerRequests.applicantUserId, account.clerkUserId),
      eq(projectOwnerRequests.status, "pending"),
    ))
    .limit(1);
  if (pending) throw new HttpError(409, "OWNER_REQUEST_PENDING", "Your owner-access request is already under review.");
  const [request] = await db.insert(projectOwnerRequests).values({
    applicantUserId: account.clerkUserId,
    message: parsed.data.message?.trim() || null,
  }).returning();
  res.status(201).json(RequestProjectOwnerAccessResponse.parse(ownerRequestRecord(request)));
});

router.get("/project-desk/projects", async (req, res): Promise<void> => {
  const account = await requireProjectDesk(req);
  const rows = account.role === "super_admin"
    ? await db.select().from(projects).where(isNull(projects.deletedAt)).orderBy(desc(projects.updatedAt))
    : await db.select().from(projects)
      .where(and(eq(projects.ownerUserId, account.clerkUserId), isNull(projects.deletedAt)))
      .orderBy(desc(projects.updatedAt));
  res.json(ListMyProjectsResponse.parse({ items: await projectRecordsFor(rows) }));
});

router.get("/project-desk/listing-settings", async (req, res): Promise<void> => {
  await requireProjectDesk(req);
  res.json(GetProjectListingSettingsResponse.parse(await readProjectListingSettings()));
});

router.post("/project-desk/projects", async (req, res): Promise<void> => {
  const account = await requireProjectDesk(req);
  if (!hasProjectDeskAccess(account)) {
    throw new HttpError(403, "PROJECT_OWNER_ACCESS_REQUIRED", "Approved project-owner or Super Admin access is required to create a project.");
  }
  const parsed = CreateProjectBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, "INVALID_PROJECT", "Complete the required project fields.");
  if ((parsed.data.projectDocuments ?? []).length) {
    throw new HttpError(400, "INVALID_PROJECT_ASSET", "Save the project draft before attaching private PDF documents.");
  }
  const [project] = await db.insert(projects).values({
    ...await projectValues(parsed.data),
    ownerUserId: account.clerkUserId,
  }).returning();
  res.status(201).json(CreateProjectResponse.parse(await projectRecordFor(project)));
});

router.get("/project-desk/projects/:projectId", async (req, res): Promise<void> => {
  const account = await requireProjectDesk(req);
  const params = GetMyProjectParams.safeParse(req.params);
  if (!params.success) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  const [project] = account.role === "super_admin"
    ? await db.select().from(projects).where(and(eq(projects.id, params.data.projectId), isNull(projects.deletedAt))).limit(1)
    : await db.select().from(projects).where(and(
      eq(projects.id, params.data.projectId),
      eq(projects.ownerUserId, account.clerkUserId),
      isNull(projects.deletedAt),
    )).limit(1);
  res.json(GetMyProjectResponse.parse(await projectRecordFor(requiredProject(project))));
});

router.patch("/project-desk/projects/:projectId", async (req, res): Promise<void> => {
  const account = await requireProjectDesk(req);
  if (!hasProjectDeskAccess(account)) {
    throw new HttpError(403, "PROJECT_OWNER_ACCESS_REQUIRED", "Approved project-owner or Super Admin access is required to edit this listing.");
  }
  const params = UpdateMyProjectParams.safeParse(req.params);
  const parsed = UpdateMyProjectBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  if (!parsed.success) throw new HttpError(400, "INVALID_PROJECT", "Complete the required project fields.");
  validateProjectAssets(params.data.projectId, parsed.data);
  const [existing] = account.role === "super_admin"
    ? await db.select().from(projects).where(and(eq(projects.id, params.data.projectId), isNull(projects.deletedAt))).limit(1)
    : await db.select().from(projects).where(and(
      eq(projects.id, params.data.projectId),
      eq(projects.ownerUserId, account.clerkUserId),
      isNull(projects.deletedAt),
    )).limit(1);
  const project = requiredProject(existing);
  if (project.isLocked && account.role !== "super_admin") throw new HttpError(403, "PROJECT_LOCKED", "This project is locked by Admin.");
  const now = new Date();
  const status: "approved" | "draft" = project.publishedSnapshot ? "approved" : "draft";
  const updateValues = {
    ...await projectValues(parsed.data, project),
    status,
    reviewStage: "submitted" as const,
    reviewReason: null,
    submittedAt: status === "approved" ? project.submittedAt : null,
    version: project.version + 1,
    updatedAt: now,
  };
  const [updated] = account.role === "super_admin"
    ? await db.update(projects).set(updateValues).where(and(
      eq(projects.id, project.id),
      eq(projects.version, project.version),
      eq(projects.status, project.status),
      isNull(projects.deletedAt),
    )).returning()
    : await db.update(projects).set(updateValues).where(and(
      eq(projects.id, project.id),
      eq(projects.ownerUserId, account.clerkUserId),
      eq(projects.isLocked, false),
      eq(projects.version, project.version),
      eq(projects.status, project.status),
      isNull(projects.deletedAt),
    )).returning();
  if (!updated) throw new HttpError(409, "PROJECT_UPDATE_CONFLICT", "The project changed or was locked before the update could be saved. Refresh and try again.");
  res.json(UpdateMyProjectResponse.parse(await projectRecordFor(updated)));
});

router.post("/project-desk/projects/:projectId/submit", async (req, res): Promise<void> => {
  const account = await requireProjectDesk(req);
  if (!hasProjectDeskAccess(account)) {
    throw new HttpError(403, "PROJECT_OWNER_ACCESS_REQUIRED", "Approved project-owner or Super Admin access is required to submit a listing.");
  }
  const params = SubmitProjectForReviewParams.safeParse(req.params);
  if (!params.success) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  const [existing] = account.role === "super_admin"
    ? await db.select().from(projects).where(and(eq(projects.id, params.data.projectId), isNull(projects.deletedAt))).limit(1)
    : await db.select().from(projects).where(and(
      eq(projects.id, params.data.projectId),
      eq(projects.ownerUserId, account.clerkUserId),
      isNull(projects.deletedAt),
    )).limit(1);
  const project = requiredProject(existing);
  if (project.isLocked && account.role !== "super_admin") throw new HttpError(403, "PROJECT_LOCKED", "This project is locked by Admin.");
  if (!project.paymentExempt) {
    const [confirmedPayment] = await db.select({ id: projectPayments.id }).from(projectPayments).where(and(
      eq(projectPayments.projectId, project.id),
      eq(projectPayments.status, "confirmed"),
    )).limit(1);
    if (!confirmedPayment) {
      throw new HttpError(409, "PROJECT_PAYMENT_REQUIRED", "Submit the configured listing payment and wait for confirmation before sending this listing for Admin review.");
    }
  }
  if (project.status === "changes_requested") {
    throw new HttpError(409, "PROJECT_CHANGES_NOT_SAVED", "Save the requested project corrections before resubmitting.");
  }
  const listingSettings = await readProjectListingSettings();
  if (!isCompleteProject(project, listingSettings.requiredDocuments)) {
    throw new HttpError(409, "PROJECT_INCOMPLETE", "Add the required project details, configured documents, official links, owner contact details, and project information before submitting.");
  }
  const mediaValid = await Promise.all([
    isValidProjectImage(project.logoPath, project.id),
    isValidProjectImage(project.bannerPath, project.id),
    ...(project.tokenLogoPath ? [isValidProjectImage(project.tokenLogoPath, project.id)] : []),
    ...project.projectDocuments.map((document) => verifyProjectAssetPdf(document.objectPath, project.id, document.size, listingSettings.maxDocumentSizeBytes).then(() => true)),
  ]);
  if (mediaValid.some((valid) => !valid)) {
    throw new HttpError(409, "PROJECT_IMAGES_INVALID", "Upload valid PNG, JPEG or WebP logo and banner files under 5 MB.");
  }
  if (project.status === "approved" && project.approvedVersion === project.version) {
    throw new HttpError(409, "PROJECT_ALREADY_APPROVED", "Make an edit before submitting this approved project again.");
  }
  if (project.status === "review_pending") {
    throw new HttpError(409, "PROJECT_ALREADY_PENDING", "This project is already awaiting Admin review.");
  }
  const updated = await db.transaction(async (tx) => {
    const updateWhere = account.role === "super_admin"
      ? and(
        eq(projects.id, project.id),
        eq(projects.version, project.version),
        eq(projects.status, project.status),
      )
      : and(
        eq(projects.id, project.id),
        eq(projects.isLocked, false),
        eq(projects.version, project.version),
        eq(projects.status, project.status),
        isNull(projects.deletedAt),
      );
    const [saved] = await tx.update(projects).set({
      status: "review_pending",
      reviewStage: "submitted",
      reviewReason: null,
      submittedAt: new Date(),
      updatedAt: new Date(),
    }).where(updateWhere).returning();
    if (!saved) return null;
    await tx.insert(adminActivity).values({
      actorUserId: account.clerkUserId,
      action: "project_submitted",
      targetId: project.id,
    });
    return saved;
  });
  if (!updated) throw new HttpError(409, "PROJECT_SUBMIT_CONFLICT", "The project changed or was locked before submission. Refresh and try again.");
  res.json(SubmitProjectForReviewResponse.parse(await projectRecordFor(updated)));
});

router.get("/project-desk/projects/:projectId/campaigns", async (req, res): Promise<void> => {
  const account = await requireProjectDesk(req);
  const params = ListMyProjectCampaignsParams.safeParse(req.params);
  if (!params.success) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  const [project] = account.role === "super_admin"
    ? await db.select().from(projects).where(eq(projects.id, params.data.projectId)).limit(1)
    : await db.select().from(projects).where(and(
      eq(projects.id, params.data.projectId),
      eq(projects.ownerUserId, account.clerkUserId),
    )).limit(1);
  requiredProject(project);
  const rows = await db.select().from(projectCampaigns)
    .where(eq(projectCampaigns.projectId, params.data.projectId))
    .orderBy(desc(projectCampaigns.createdAt));
  res.json(ListMyProjectCampaignsResponse.parse({ items: rows.map(campaignRecord) }));
});

router.get("/project-desk/campaigns/:campaignId/funding", async (req, res): Promise<void> => {
  const account = await requireProjectDesk(req);
  const params = GetCampaignFundingParams.safeParse(req.params);
  if (!params.success) throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "Campaign funding is unavailable.");

  const campaignWhere = account.role === "super_admin"
    ? eq(projectCampaigns.id, params.data.campaignId)
    : and(
      eq(projectCampaigns.id, params.data.campaignId),
      eq(projectCampaigns.ownerUserId, account.clerkUserId),
    );
  const [campaign] = await db.select().from(projectCampaigns).where(campaignWhere).limit(1);
  if (!campaign || campaign.isOfficial || !campaign.projectId) {
    throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "Campaign funding is unavailable.");
  }

  const [project] = await db.select().from(projects)
    .where(eq(projects.id, campaign.projectId))
    .limit(1);
  if (!project) throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "Campaign funding is unavailable.");

  const [claimRows, referralRows, completionRows, monitorRows] = await Promise.all([
    db.select({
      status: campaignClaimTaskItems.status,
      rewardAmount: campaignClaimTaskItems.rewardAmount,
      attemptStatus: campaignClaimAttempts.status,
    })
      .from(campaignClaimTaskItems)
      .innerJoin(campaignClaimAttempts, eq(campaignClaimTaskItems.attemptId, campaignClaimAttempts.id))
      .where(eq(campaignClaimAttempts.campaignId, campaign.id)),
    db.select({
      status: campaignReferralRewards.status,
      rewardAmount: campaignReferralRewards.rewardAmount,
    })
      .from(campaignReferralRewards)
      .innerJoin(campaignTaskCompletions, eq(campaignTaskCompletions.id, campaignReferralRewards.sourceCompletionId))
      .where(and(
        eq(campaignReferralRewards.campaignId, campaign.id),
        eq(campaignTaskCompletions.verificationStatus, "verified"),
      )),
    db.select({ taskId: campaignTaskCompletions.taskId })
      .from(campaignTaskCompletions)
      .where(and(
        eq(campaignTaskCompletions.campaignId, campaign.id),
        eq(campaignTaskCompletions.verificationStatus, "verified"),
      )),
    db.select().from(campaignFundingMonitor)
      .where(eq(campaignFundingMonitor.campaignId, campaign.id))
      .limit(1),
  ]);

  const monitor = monitorRows[0];
  const published = campaign.publishedSnapshot;
  const tasks = published
    ? publishedCampaignTasks(published)
    : campaign.tasks;
  const snapshotReferralRewardAmount = published?.referralRewardAmount;
  const referralRewardAmount = typeof snapshotReferralRewardAmount === "string"
    && /^\d+(?:\.\d{1,18})?$/.test(snapshotReferralRewardAmount)
    ? snapshotReferralRewardAmount
    : campaign.referralRewardAmount;
  const contractAddress = typeof published?.campaignContractAddress === "string"
    ? published.campaignContractAddress.trim() || null
    : campaign.campaignContractAddress?.trim() || null;
  const network = typeof published?.network === "string" ? published.network : campaign.network;
  const tokenSymbol = typeof published?.tokenSymbol === "string" ? published.tokenSymbol : campaign.tokenSymbol;
  const publishedTokenContract = project.publishedSnapshot?.tokenContractAddress;
  const tokenContractAddress = typeof publishedTokenContract === "string"
    ? publishedTokenContract.trim()
    : project.tokenContractAddress?.trim() ?? "";
  const currentContractTokenBalance = monitor?.currentContractTokenBalance ?? null;
  let balanceSourceStatus:
    | "contract_not_attached"
    | "token_contract_not_configured"
    | "network_integration_required"
    | "balance_read_failed"
    | "connected" = !contractAddress
      ? "contract_not_attached"
      : !tokenContractAddress
        ? "token_contract_not_configured"
        : monitor?.balanceStatus === "read_failed"
          ? "balance_read_failed"
          : monitor?.balanceStatus === "connected" || monitor?.balanceStatus === "low" || monitor?.balanceStatus === "exhausted"
            ? "connected"
            : "network_integration_required";

  const calculated = calculateCampaignFunding({
    tasks,
    referralRewardAmount,
    reservedTaskRewards: claimRows.filter((row) => row.status === "reserved").map((row) => row.rewardAmount),
    accruedReferralLiabilities: referralRows.filter((row) => row.status === "accrued").map((row) => row.rewardAmount),
    currentContractTokenBalance,
  });
  const publishedRewardByTask = new Map(tasks.map((task) => [task.id, task.rewardAmount]));
  const recordedTaskAllocation = sumTokenAmounts(completionRows.flatMap((completion) => {
    const reward = publishedRewardByTask.get(completion.taskId);
    return reward === undefined ? [] : [reward];
  }));
  const totalAllocatedTokens = sumTokenAmounts([
    recordedTaskAllocation,
    sumTokenAmounts(referralRows.map((row) => row.rewardAmount)),
  ]);
  const totalDistributedTokens = sumTokenAmounts(claimRows
    .filter((row) => row.status === "claimed" && row.attemptStatus === "verified")
    .map((row) => row.rewardAmount));
  const balanceCheckedAt = monitor?.lastCheckedAt?.toISOString() ?? null;

  res.json(GetCampaignFundingResponse.parse({
    campaignId: campaign.id,
    projectId: project.id,
    network,
    tokenSymbol,
    campaignContractAddress: contractAddress,
    tokenContractAddress,
    ...calculated,
    totalDepositedTokens: monitor?.totalDepositedTokens ?? null,
    totalAllocatedTokens,
    totalDistributedTokens,
    currentContractTokenBalance,
    monitorStatus: monitor?.balanceStatus ?? "not_configured",
    gasFundingStatus: campaign.gasPayer === "project_owner"
      ? monitor?.gasFundingStatus ?? "unknown"
      : "not_applicable",
    balanceSourceStatus,
    balanceCheckedAt,
    completedAt: monitor?.completedAt?.toISOString() ?? null,
  }));
});

router.post("/project-desk/projects/:projectId/campaigns", async (req, res): Promise<void> => {
  const account = await requireProjectDesk(req);
  if (!hasProjectDeskAccess(account)) {
    throw new HttpError(403, "PROJECT_OWNER_ACCESS_REQUIRED", "Approved project-owner or Super Admin access is required to add a campaign.");
  }
  const params = CreateProjectCampaignParams.safeParse(req.params);
  const parsed = CreateProjectCampaignBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  if (!parsed.success) throw new HttpError(400, "INVALID_CAMPAIGN", "Complete the required campaign fields.");
  validateCampaignDates(parsed.data);
  const [project] = account.role === "super_admin"
    ? await db.select().from(projects).where(eq(projects.id, params.data.projectId)).limit(1)
    : await db.select().from(projects).where(and(
      eq(projects.id, params.data.projectId),
      eq(projects.ownerUserId, account.clerkUserId),
      eq(projects.isLocked, false),
    )).limit(1);
  requiredProject(project);
  const [campaign] = await db.insert(projectCampaigns).values({
    ...await campaignValues(parsed.data),
    projectId: project.id,
    ownerUserId: account.clerkUserId,
    tokenSymbol: project.tokenSymbol,
  }).returning();
  res.status(201).json(CreateProjectCampaignResponse.parse(campaignRecord(campaign)));
});

router.post("/project-desk/campaigns/gas-estimate", async (req, res): Promise<void> => {
  await requireProjectDesk(req);
  const parsed = EstimateCampaignGasFundingBody.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, "INVALID_GAS_ESTIMATE_REQUEST", "Choose a supported network and a valid promotion target.");
  }
  try {
    const estimate = await estimateCampaignGas(parsed.data.network, parsed.data.promotionTarget);
    res.json(EstimateCampaignGasFundingResponse.parse(estimate));
  } catch (error) {
    if (error instanceof CampaignGasEstimateUnavailable) {
      const status = error.code === "GAS_ESTIMATE_NETWORK_UNSUPPORTED" ? 422 : 503;
      throw new HttpError(status, error.code, error.message);
    }
    throw error;
  }
});

router.patch("/project-desk/campaigns/:campaignId", async (req, res): Promise<void> => {
  const account = await requireProjectDesk(req);
  if (!hasProjectDeskAccess(account)) {
    throw new HttpError(403, "PROJECT_OWNER_ACCESS_REQUIRED", "Approved project-owner or Super Admin access is required to edit this campaign.");
  }
  const params = UpdateProjectCampaignParams.safeParse(req.params);
  const parsed = UpdateProjectCampaignBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "Campaign configuration not found.");
  if (!parsed.success) throw new HttpError(400, "INVALID_CAMPAIGN", "Complete the required campaign fields.");
  validateCampaignDates(parsed.data);
  const [existing] = account.role === "super_admin"
    ? await db.select().from(projectCampaigns).where(eq(projectCampaigns.id, params.data.campaignId)).limit(1)
    : await db.select().from(projectCampaigns).where(and(
      eq(projectCampaigns.id, params.data.campaignId),
      eq(projectCampaigns.ownerUserId, account.clerkUserId),
    )).limit(1);
  const campaign = requiredCampaign(existing);
  if (campaign.isOfficial || !campaign.projectId) {
    throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "The official campaign is managed separately by Admin.");
  }
  if (campaign.isLocked && account.role !== "super_admin") throw new HttpError(403, "CAMPAIGN_LOCKED", "This campaign is locked by Admin.");
  const [project] = account.role === "super_admin"
    ? await db.select().from(projects).where(eq(projects.id, campaign.projectId)).limit(1)
    : await db.select().from(projects).where(and(
      eq(projects.id, campaign.projectId),
      eq(projects.ownerUserId, account.clerkUserId),
      eq(projects.isLocked, false),
    )).limit(1);
  requiredProject(project);
  const nextUpdatedAt = new Date(Math.max(Date.now(), campaign.updatedAt.getTime() + 1));
  const updateValues = {
    ...await campaignValues(parsed.data, campaign.tasks),
    tokenSymbol: project.tokenSymbol,
    status: campaign.publishedSnapshot ? "review_pending" : "draft",
    reviewReason: null,
    submittedAt: campaign.publishedSnapshot ? new Date() : null,
    updatedAt: nextUpdatedAt,
  };
  const updateWhere = account.role === "super_admin"
    ? and(
      eq(projectCampaigns.id, campaign.id),
        sql`${projectCampaigns.updatedAt} >= ${campaign.updatedAt} AND ${projectCampaigns.updatedAt} < ${new Date(campaign.updatedAt.getTime() + 1)}`,
      eq(projectCampaigns.status, campaign.status),
    )
    : and(
      eq(projectCampaigns.id, campaign.id),
      eq(projectCampaigns.ownerUserId, account.clerkUserId),
      eq(projectCampaigns.isLocked, false),
      sql`${projectCampaigns.updatedAt} >= ${campaign.updatedAt} AND ${projectCampaigns.updatedAt} < ${new Date(campaign.updatedAt.getTime() + 1)}`,
      eq(projectCampaigns.status, campaign.status),
    );
  const [updated] = await db.update(projectCampaigns).set(updateValues).where(updateWhere).returning();
  if (!updated) throw new HttpError(409, "CAMPAIGN_UPDATE_CONFLICT", "The campaign or its project changed or was locked before the update could be saved. Refresh and try again.");
  res.json(UpdateProjectCampaignResponse.parse(campaignRecord(updated)));
});

router.post("/project-desk/campaigns/:campaignId/submit", async (req, res): Promise<void> => {
  const account = await requireProjectDesk(req);
  if (!hasProjectDeskAccess(account)) {
    throw new HttpError(403, "PROJECT_OWNER_ACCESS_REQUIRED", "Approved project-owner or Super Admin access is required to submit a campaign.");
  }
  const params = SubmitProjectCampaignForReviewParams.safeParse(req.params);
  if (!params.success) throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "Campaign configuration not found.");
  const precondition = SubmitProjectCampaignForReviewBody.safeParse(req.body);
  if (!precondition.success) {
    throw new HttpError(400, "INVALID_CAMPAIGN_REVIEW_PRECONDITION", "Refresh the campaign before submitting its funding summary.");
  }
  const [campaign] = account.role === "super_admin"
    ? await db.select().from(projectCampaigns).where(eq(projectCampaigns.id, params.data.campaignId)).limit(1)
    : await db.select().from(projectCampaigns).where(and(
      eq(projectCampaigns.id, params.data.campaignId),
      eq(projectCampaigns.ownerUserId, account.clerkUserId),
      eq(projectCampaigns.isLocked, false),
    )).limit(1);
  const found = requiredCampaign(campaign);
  if (found.isOfficial || !found.projectId) {
    throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "The official campaign is managed separately by Admin.");
  }
  if (found.gasPayer !== "user") {
    throw new HttpError(409, "CAMPAIGN_GAS_PAYER_UNSUPPORTED", "Update the campaign to participant-paid gas before submitting it for Admin review.");
  }
  if (precondition.data.expectedUpdatedAt.getTime() !== found.updatedAt.getTime()) {
    throw new HttpError(409, "CAMPAIGN_UPDATE_CONFLICT", "The campaign changed after its funding summary was generated. Refresh and calculate the latest summary before submitting.");
  }
  if (found.endsAt <= found.startsAt) throw new HttpError(409, "CAMPAIGN_INCOMPLETE", "Campaign end time must be after its start time.");
  if (found.airdropType !== "testnet" && found.airdropType !== "mainnet") {
    throw new HttpError(409, "CAMPAIGN_TYPE_REQUIRED", "Choose Testnet or Mainnet before submitting this campaign for review.");
  }
  if (found.promotionTarget === null || !Number.isSafeInteger(found.promotionTarget) || found.promotionTarget < 1) {
    throw new HttpError(409, "CAMPAIGN_PROMOTION_TARGET_REQUIRED", "Set a valid Airdrop Promotion Target before submitting this campaign for review.");
  }
  if (found.publishedSnapshot && found.status === "approved") {
    throw new HttpError(409, "CAMPAIGN_ALREADY_APPROVED", "Make an edit before submitting this approved campaign again.");
  }
  if (found.status === "review_pending") {
    throw new HttpError(409, "CAMPAIGN_ALREADY_PENDING", "This campaign is already awaiting Admin review.");
  }
  const [project] = account.role === "super_admin"
    ? await db.select().from(projects).where(eq(projects.id, found.projectId)).limit(1)
    : await db.select().from(projects).where(and(
      eq(projects.id, found.projectId),
      eq(projects.ownerUserId, account.clerkUserId),
      eq(projects.isLocked, false),
    )).limit(1);
  requiredProject(project);
  const nextUpdatedAt = new Date(Math.max(Date.now(), found.updatedAt.getTime() + 1));
  const updated = await db.transaction(async (tx) => {
    const updateWhere = account.role === "super_admin"
      ? and(
        eq(projectCampaigns.id, found.id),
        sql`${projectCampaigns.updatedAt} >= ${found.updatedAt} AND ${projectCampaigns.updatedAt} < ${new Date(found.updatedAt.getTime() + 1)}`,
        eq(projectCampaigns.status, found.status),
      )
      : and(
        eq(projectCampaigns.id, found.id),
        eq(projectCampaigns.isLocked, false),
        sql`${projectCampaigns.updatedAt} >= ${found.updatedAt} AND ${projectCampaigns.updatedAt} < ${new Date(found.updatedAt.getTime() + 1)}`,
        eq(projectCampaigns.status, found.status),
      );
    const [saved] = await tx.update(projectCampaigns).set({
      status: "review_pending",
      reviewReason: null,
      submittedAt: new Date(),
      updatedAt: nextUpdatedAt,
    }).where(updateWhere).returning();
    if (!saved) return null;
    await tx.insert(adminActivity).values({
      actorUserId: account.clerkUserId,
      action: "campaign_submitted",
      targetId: found.id,
    });
    return saved;
  });
  if (!updated) throw new HttpError(409, "CAMPAIGN_SUBMIT_CONFLICT", "The campaign changed or was locked before submission. Refresh and try again.");
  res.json(SubmitProjectCampaignForReviewResponse.parse(campaignRecord(updated)));
});

router.post("/project-desk/projects/:projectId/assets/upload-url", async (req, res): Promise<void> => {
  const account = await requireAccount(req);
  const params = RequestProjectAssetUploadUrlParams.safeParse(req.params);
  const parsed = RequestProjectAssetUploadUrlBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  if (!parsed.success) throw new HttpError(400, "INVALID_PROJECT_ASSET", "Choose a valid image or PDF file.");
  const listingSettings = await readProjectListingSettings();
  const metadataValid = parsed.data.assetKind === "document"
    ? isValidProjectPdfMetadata(parsed.data.contentType, parsed.data.size, listingSettings.maxDocumentSizeBytes)
    : isValidProjectImageMetadata(parsed.data.contentType, parsed.data.size);
  if (!metadataValid) {
    throw new HttpError(400, "INVALID_PROJECT_ASSET", parsed.data.assetKind === "document"
      ? `Choose a PDF no larger than ${Math.floor(listingSettings.maxDocumentSizeBytes / (1024 * 1024))} MB.`
      : "Choose a PNG, JPEG or WebP image under 5 MB.");
  }
  const isOwner = account.role === "project_owner";
  const isAdmin = account.role === "admin" || account.role === "super_admin";
  if (!isOwner && !isAdmin) {
    throw new HttpError(403, "PROJECT_OWNER_ACCESS_REQUIRED", "Approved Project Desk or Admin access is required to upload project media.");
  }
  const [project] = isAdmin
    ? await db.select().from(projects).where(and(
      eq(projects.id, params.data.projectId),
    )).limit(1)
    : await db.select().from(projects).where(and(
      eq(projects.id, params.data.projectId),
      eq(projects.ownerUserId, account.clerkUserId),
      eq(projects.isLocked, false),
    )).limit(1);
  requiredProject(project);
  if (parsed.data.assetKind !== "document") {
    const existingPath = parsed.data.assetKind === "logo"
      ? project.logoPath
      : parsed.data.assetKind === "banner"
        ? project.bannerPath
        : parsed.data.assetKind === "token_logo"
          ? project.tokenLogoPath
          : project.projectImages[0] ?? null;
    if (!projectAssetPath(project.id, existingPath)) {
      throw new HttpError(400, "INVALID_PROJECT_ASSET", "Project image path is invalid.");
    }
  }
  const upload = await createProjectAssetUpload(project.id);
  res.json(RequestProjectAssetUploadUrlResponse.parse(upload));
});

export default router;
