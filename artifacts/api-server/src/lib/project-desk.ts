import type { Project, ProjectCampaign, ProjectOwnerRequest } from "@workspace/db";
import type { ProjectPublicSnapshot } from "@workspace/db";

export function projectInputFromRow(project: Project) {
  return {
    name: project.name,
    description: project.description,
    companyName: project.companyName,
    category: project.category,
    logoPath: project.logoPath,
    bannerPath: project.bannerPath,
    projectImages: project.projectImages,
    projectDocuments: project.projectDocuments,
    tokenName: project.tokenName,
    tokenSymbol: project.tokenSymbol,
    tokenDetails: project.tokenDetails,
    tokenDeployed: project.tokenDeployed,
    tokenContractAddress: project.tokenContractAddress,
    network: project.network,
    smartContractDetails: project.smartContractDetails,
    website: project.website,
    documentationUrl: project.documentationUrl,
    socialLinks: project.socialLinks,
    additionalInformation: project.additionalInformation,
  };
}

export function projectRecord(project: Project) {
  return {
    ...projectInputFromRow(project),
    id: project.id,
    status: project.status as "draft" | "review_pending" | "approved" | "rejected",
    isEnabled: project.isEnabled,
    isLocked: project.isLocked,
    isPubliclyVisible: project.isPubliclyVisible,
    isFeatured: project.isFeatured,
    isVerified: project.isVerified,
    adminLabels: project.adminLabels,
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
  return projectInputFromRow(project);
}

export function campaignInputFromRow(campaign: ProjectCampaign) {
  return {
    name: campaign.name,
    description: campaign.description,
    startsAt: campaign.startsAt.toISOString(),
    endsAt: campaign.endsAt.toISOString(),
    network: campaign.network,
    airdropType: campaign.airdropType,
    campaignContractAddress: campaign.campaignContractAddress,
    tasks: campaign.tasks,
    referralRewardAmount: campaign.referralRewardAmount,
    referralRewardDetails: campaign.referralRewardDetails,
    tokenDistributionDetails: campaign.tokenDistributionDetails,
    gasPayer: campaign.gasPayer as "project_owner" | "user",
  };
}

export function campaignRecord(campaign: ProjectCampaign) {
  return {
    ...campaignInputFromRow(campaign),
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
  return {
    ...campaignInputFromRow(campaign),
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

export function isCompleteProject(project: Project): boolean {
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
  ].every((value) => typeof value === "string" && value.trim().length > 0)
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
