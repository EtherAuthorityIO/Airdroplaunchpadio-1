import type { Project, ProjectCampaign, ProjectOwnerRequest } from "@workspace/db";
import type { ProjectPublicSnapshot } from "@workspace/db";
import type { ProjectDocumentRole } from "@workspace/db";
import { multiplyTokenAmount, sumTokenAmounts } from "./campaign-tasks";

export function isValidCampaignTimezone(value: string | null | undefined): boolean {
  if (value == null || value.trim() === "") return true;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value.trim() }).format(0);
    return true;
  } catch {
    return false;
  }
}

export function projectInputFromRow(project: Project) {
  return {
    name: project.name,
    description: project.description,
    companyName: project.companyName,
    companyRegistrationCountry: project.companyRegistrationCountry,
    companyRegistrationNumber: project.companyRegistrationNumber,
    companyWebsite: project.companyWebsite,
    companyProfile: project.companyProfile,
    category: project.category,
    projectType: project.projectType,
    projectLaunchInfo: project.projectLaunchInfo,
    aboutProject: project.aboutProject,
    projectVision: project.projectVision,
    projectMission: project.projectMission,
    problemBeingSolved: project.problemBeingSolved,
    projectSolution: project.projectSolution,
    mainFeatures: project.mainFeatures,
    productUtility: project.productUtility,
    ecosystemInformation: project.ecosystemInformation,
    developmentStage: project.developmentStage,
    targetAudience: project.targetAudience,
    logoPath: project.logoPath,
    bannerPath: project.bannerPath,
    projectImages: project.projectImages,
    projectDocuments: project.projectDocuments,
    tokenLogoPath: project.tokenLogoPath,
    tokenName: project.tokenName,
    tokenSymbol: project.tokenSymbol,
    tokenDetails: project.tokenDetails,
    tokenTotalSupply: project.tokenTotalSupply,
    tokenUtility: project.tokenUtility,
    tokenDistribution: project.tokenDistribution,
    tokenLaunchInfo: project.tokenLaunchInfo,
    tokenDeployed: project.tokenDeployed,
    tokenContractAddress: project.tokenContractAddress,
    network: project.network,
    smartContractDetails: project.smartContractDetails,
    website: project.website,
    documentationUrl: project.documentationUrl,
    socialLinks: project.socialLinks,
    ownerRepresentativeName: project.ownerRepresentativeName,
    ownerContactEmail: project.ownerContactEmail,
    ownerTelegramHandle: project.ownerTelegramHandle,
    additionalInformation: project.additionalInformation,
  };
}

export type PublicProjectStatus = "upcoming" | "running" | "inactive" | "completed";

export function resolvePublicProjectStatus(
  project: Project,
  campaigns: Pick<ProjectCampaign, "startsAt" | "endsAt" | "publishedSnapshot" | "statusOverride" | "isEnabled">[],
  now = Date.now(),
): PublicProjectStatus {
  if (project.projectStatusOverride) return project.projectStatusOverride as PublicProjectStatus;
  const schedules = campaigns.flatMap((campaign) => {
    const snapshot = campaign.publishedSnapshot;
    const startsAt = typeof snapshot?.startsAt === "string" ? Date.parse(snapshot.startsAt) : campaign.startsAt.getTime();
    const endsAt = typeof snapshot?.endsAt === "string" ? Date.parse(snapshot.endsAt) : campaign.endsAt.getTime();
    if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt)) return [];
    return [{ startsAt, endsAt, override: campaign.statusOverride, enabled: campaign.isEnabled }];
  });
  if (schedules.some((schedule) => schedule.enabled && schedule.startsAt <= now && now < schedule.endsAt && schedule.override !== "inactive" && schedule.override !== "complete")) return "running";
  if (schedules.some((schedule) => schedule.enabled && schedule.startsAt > now && schedule.override !== "inactive" && schedule.override !== "complete")) return "upcoming";
  return schedules.length && schedules.every((schedule) => (
    schedule.override === "complete" || schedule.endsAt <= now
  )) ? "completed" : "inactive";
}

export function projectRecord(project: Project, projectStatus?: PublicProjectStatus) {
  return {
    ...projectInputFromRow(project),
    id: project.id,
    status: project.status as "draft" | "review_pending" | "changes_requested" | "approved" | "rejected",
    reviewStage: project.reviewStage as "submitted" | "under_verification",
    projectStatus: projectStatus ?? (project.projectStatusOverride as PublicProjectStatus | null) ?? "inactive",
    projectStatusOverride: project.projectStatusOverride as PublicProjectStatus | null,
    inactiveReason: project.inactiveReason,
    displayOrder: project.displayOrder,
    isArchived: project.deletedAt !== null,
    isLocked: project.isLocked,
    paymentExempt: project.paymentExempt,
    reviewReason: project.reviewReason,
    version: project.version,
    approvedVersion: project.approvedVersion,
    submittedAt: project.submittedAt?.toISOString() ?? null,
    reviewedAt: project.reviewedAt?.toISOString() ?? null,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  };
}

export function projectSnapshot(project: Project): ProjectPublicSnapshot {
  const { companyRegistrationNumber: _privateRegistrationNumber, ...snapshot } = projectInputFromRow(project);
  return snapshot;
}

export function campaignInputFromRow(campaign: ProjectCampaign) {
  return {
    name: campaign.name,
    description: campaign.description,
    startsAt: campaign.startsAt.toISOString(),
    endsAt: campaign.endsAt.toISOString(),
    timezone: campaign.timezone,
    campaignInstructions: campaign.campaignInstructions,
    eligibilityConditions: campaign.eligibilityConditions,
    participationLimit: campaign.participationLimit,
    network: campaign.network,
    airdropType: campaign.airdropType,
    campaignContractAddress: campaign.campaignContractAddress,
    tasks: campaign.tasks,
    referralRewardAmount: campaign.referralRewardAmount,
    referralRewardDetails: campaign.referralRewardDetails,
    promotionTarget: campaign.promotionTarget,
    tokenDistributionDetails: campaign.tokenDistributionDetails,
    gasPayer: campaign.gasPayer as "project_owner" | "user",
  };
}

export function campaignRecord(campaign: ProjectCampaign) {
  const taskRewardPerParticipant = sumTokenAmounts(campaign.tasks.map((task) => task.rewardAmount));
  const target = campaign.promotionTarget;
  return {
    ...campaignInputFromRow(campaign),
    taskRewardPerParticipant,
    taskTokensRequired: target === null ? null : multiplyTokenAmount(taskRewardPerParticipant, target),
    referralTokensRequired: target === null ? null : multiplyTokenAmount(campaign.referralRewardAmount, target),
    totalTokenRequirement: target === null ? null : multiplyTokenAmount(
      sumTokenAmounts([taskRewardPerParticipant, campaign.referralRewardAmount]),
      target,
    ),
    id: campaign.id,
    projectId: campaign.projectId,
    status: campaign.status as "draft" | "review_pending" | "approved" | "rejected",
    isEnabled: campaign.isEnabled,
    isLocked: campaign.isLocked,
    hasPublishedSnapshot: Boolean(campaign.publishedSnapshot),
    statusOverride: campaign.statusOverride,
    isPinned: campaign.isPinned,
    displayOrder: campaign.displayOrder,
    adminLabels: campaign.adminLabels,
    reviewReason: campaign.reviewReason,
    createdAt: campaign.createdAt.toISOString(),
    updatedAt: campaign.updatedAt.toISOString(),
  };
}

export function campaignSnapshot(campaign: ProjectCampaign) {
  const input = campaignInputFromRow(campaign);
  const publicInput = Object.fromEntries(
    Object.entries(input).filter(([key]) => key !== "promotionTarget"),
  );
  return {
    ...publicInput,
    id: campaign.id,
  };
}

export function ownerRequestRecord(request: ProjectOwnerRequest) {
  return {
    status: request.status as "pending" | "approved" | "rejected",
    requestId: request.id,
    message: request.message,
    reviewReason: request.reviewReason,
    createdAt: request.createdAt.toISOString(),
    reviewedAt: request.reviewedAt?.toISOString() ?? null,
  };
}

export function isCompleteProject(project: Project, requiredDocuments: ProjectDocumentRole[] = ["whitepaper"]): boolean {
  return [
    project.name,
    project.description,
    project.logoPath,
    project.bannerPath,
    project.tokenName,
    project.tokenSymbol,
    project.tokenDetails,
    project.network,
    project.smartContractDetails,
    project.website,
    project.ownerRepresentativeName,
    project.ownerContactEmail,
    project.ownerTelegramHandle,
  ].every((value) => typeof value === "string" && value.trim().length > 0)
    && requiredDocuments.every((role) => project.projectDocuments.some((document) => document.role === role))
    && ["telegram group", "x/twitter", "youtube", "official blog"].every((required) => (
      project.socialLinks.some((link) => link.label.trim().toLowerCase() === required && /^https:\/\//i.test(link.url))
    ))
    && (!project.tokenDeployed || Boolean(project.tokenContractAddress?.trim()));
}

export function projectAssetPath(projectId: string, path: string | null | undefined): boolean {
  return !path || path.startsWith(`/objects/projects/${projectId}/`);
}

export function projectImagePathsValid(projectId: string, paths: string[] | null | undefined): boolean {
  return !paths || (
    paths.length <= 8
    && new Set(paths).size === paths.length
    && paths.every((path) => projectAssetPath(projectId, path))
  );
}
