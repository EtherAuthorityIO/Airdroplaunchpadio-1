import { Router, type IRouter } from "express";
import { and, asc, desc, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { getRequestAuth } from "../../lib/session-auth";
import {
  GetProjectAssetParams,
  GetProjectDocumentParams,
  GetProjectGalleryImageParams,
  ListPublicProjectsResponse,
} from "@workspace/api-zod";
import { campaignFundingMonitor, db, platformSettings, projectCampaigns, projects } from "@workspace/db";
import { createProjectAssetReadUrl } from "../../lib/project-asset-storage";
import { requireAccount } from "../../lib/authz";
import { projectInputFromRow, resolvePublicProjectStatus } from "../../lib/project-desk";
import { prioritizeCampaigns, type CampaignSortMode } from "../../lib/campaign-priority";
import { HttpError } from "../../middlewares/errors";
import { isPubliclyPublishedProject, publicProjectCondition } from "../../lib/project-visibility";

const router: IRouter = Router();

router.get("/projects", async (_req, res): Promise<void> => {
  const rows = await db.select().from(projects)
    .where(publicProjectCondition())
    .orderBy(asc(projects.displayOrder), desc(projects.updatedAt), asc(projects.id));
  const projectIds = rows.map((project) => project.id);
  const lifecycleCampaignRows = projectIds.length
    ? await db.select({
      campaign: projectCampaigns,
    }).from(projectCampaigns)
      .where(inArray(projectCampaigns.projectId, projectIds))
    : [];
  const lifecycleCampaignsByProject = new Map<string, typeof lifecycleCampaignRows>();
  for (const row of lifecycleCampaignRows) {
    if (!row.campaign.projectId) continue;
    lifecycleCampaignsByProject.set(row.campaign.projectId, [
      ...(lifecycleCampaignsByProject.get(row.campaign.projectId) ?? []),
      row,
    ]);
  }
  const [sortSettings] = await db.select({ campaignSortMode: platformSettings.campaignSortMode })
    .from(platformSettings)
    .limit(1);
  const sortMode = (sortSettings?.campaignSortMode ?? "automatic") as CampaignSortMode;
  const approvedCampaignRows = projectIds.length
    ? await db.select({
      campaign: projectCampaigns,
      completedAt: campaignFundingMonitor.completedAt,
    }).from(projectCampaigns)
      .leftJoin(campaignFundingMonitor, eq(campaignFundingMonitor.campaignId, projectCampaigns.id))
      .where(and(
      inArray(projectCampaigns.projectId, projectIds),
      eq(projectCampaigns.isOfficial, false),
      or(
        eq(projectCampaigns.isEnabled, true),
        isNotNull(campaignFundingMonitor.completedAt),
      ),
      eq(projectCampaigns.isLocked, false),
      // Keep the last approved snapshot visible while an edited revision is pending or rejected.
      isNotNull(projectCampaigns.publishedSnapshot),
     ))
    : [];
  const approvedById = new Map(approvedCampaignRows.map((row) => [row.campaign.id, row]));
  const prioritizedCampaigns = prioritizeCampaigns(approvedCampaignRows.map((row) => row.campaign), sortMode);
  const campaignsByProject = new Map<string, typeof approvedCampaignRows>();
  for (const ranked of prioritizedCampaigns) {
    const row = approvedById.get(ranked.campaign.id);
    if (!row) continue;
    const campaign = row.campaign;
    if (!campaign.projectId) continue;
    const group = campaignsByProject.get(campaign.projectId) ?? [];
    group.push({ ...row, campaign: { ...row.campaign, displayOrder: ranked.displayOrder } });
    campaignsByProject.set(campaign.projectId, group);
  }
  res.json(ListPublicProjectsResponse.parse({
    items: rows.flatMap((project) => {
      const projectSnapshot = project.publishedSnapshot ?? projectInputFromRow(project);
      const { companyRegistrationNumber: _privateRegistrationNumber, ...publicProjectSnapshot } =
        projectSnapshot as typeof projectSnapshot & { companyRegistrationNumber?: string | null };
      const campaigns = (campaignsByProject.get(project.id) ?? []).flatMap((campaignRow) => {
        const campaign = campaignRow.campaign;
        if (!campaign.publishedSnapshot) return [];
        const snapshot = campaign.publishedSnapshot as Record<string, unknown>;
        const start = typeof snapshot.startsAt === "string" ? Date.parse(snapshot.startsAt) : Number.NaN;
        const end = typeof snapshot.endsAt === "string" ? Date.parse(snapshot.endsAt) : Number.NaN;
        const status = campaignFundingStatus(campaignRow.completedAt, start, end);
        const discoveryStatus = campaignRow.completedAt || (Number.isFinite(end) && Date.now() >= end)
          ? "complete"
          : Number.isFinite(start) && Date.now() < start
            ? "upcoming"
            : campaign.isEnabled ? "running" : "inactive";
        return [{
          id: campaign.id,
          name: snapshot.name,
          description: snapshot.description,
          startsAt: snapshot.startsAt,
          endsAt: snapshot.endsAt,
          timezone: snapshot.timezone ?? campaign.timezone ?? null,
          campaignInstructions: snapshot.campaignInstructions ?? campaign.campaignInstructions ?? null,
          eligibilityConditions: snapshot.eligibilityConditions ?? campaign.eligibilityConditions ?? null,
          participationLimit: snapshot.participationLimit ?? campaign.participationLimit ?? null,
          network: snapshot.network,
          airdropType: snapshot.airdropType === "testnet" || snapshot.airdropType === "mainnet" ? snapshot.airdropType : null,
          tokenSymbol: typeof snapshot.tokenSymbol === "string" ? snapshot.tokenSymbol : projectSnapshot.tokenSymbol,
          tasks: snapshot.tasks,
          referralRewardAmount: snapshot.referralRewardAmount ?? "0",
          referralRewardDetails: snapshot.referralRewardDetails ?? null,
          tokenDistributionDetails: snapshot.tokenDistributionDetails,
          gasPayer: snapshot.gasPayer,
          status,
          discoveryStatus,
          fundingExhausted: Boolean(campaignRow.completedAt),
          displayOrder: campaign.displayOrder,
        }];
      });
      return [{
        id: project.id,
        ...publicProjectSnapshot,
        ownerRepresentativeName: null,
        ownerContactEmail: null,
        ownerTelegramHandle: null,
        companyName: projectSnapshot.companyName ?? null,
        category: projectSnapshot.category ?? null,
        projectImages: projectSnapshot.projectImages ?? [],
        projectDocuments: (projectSnapshot.projectDocuments ?? []).map(({ id, fileName, size, role }) => ({ id, fileName, size, role })),
        tokenDeployed: projectSnapshot.tokenDeployed ?? Boolean(projectSnapshot.tokenContractAddress?.trim()),
        documentationUrl: projectSnapshot.documentationUrl ?? null,
        projectStatus: resolvePublicProjectStatus(project, (lifecycleCampaignsByProject.get(project.id) ?? []).map(({ campaign }) => campaign)),
        inactiveReason: project.inactiveReason,
        displayOrder: project.displayOrder,
        campaigns,
      }];
    }),
  }));
});

export function campaignFundingStatus(
  completedAt: Date | null,
  start: number,
  end: number,
): "active" | "upcoming" | "completed" {
  if (completedAt) return "completed";
  const now = Date.now();
  if (Number.isFinite(end) && now >= end) return "completed";
  if (Number.isFinite(start) && now < start) return "upcoming";
  return "active";
}

router.get("/projects/:projectId/assets/:assetKind", async (req, res): Promise<void> => {
  const params = GetProjectAssetParams.safeParse(req.params);
  if (!params.success) throw new HttpError(404, "PROJECT_ASSET_NOT_FOUND", "Project image not found.");
  const [project] = await db.select().from(projects).where(eq(projects.id, params.data.projectId)).limit(1);
  if (!project) throw new HttpError(404, "PROJECT_ASSET_NOT_FOUND", "Project image not found.");
  const snapshot = project.publishedSnapshot ?? projectInputFromRow(project);
  const publishedPath = params.data.assetKind === "logo"
    ? snapshot?.logoPath
    : params.data.assetKind === "banner"
      ? snapshot?.bannerPath
      : snapshot?.tokenLogoPath;
  let objectPath: string | null = null;
  let isPublic = false;
  if (isPubliclyPublishedProject(project) && publishedPath) {
    objectPath = publishedPath;
    isPublic = true;
  } else if (getRequestAuth(req).userId) {
    const account = await requireAccount(req);
    if (
      account.clerkUserId === project.ownerUserId
      || account.role === "admin"
      || account.role === "super_admin"
    ) {
      objectPath = params.data.assetKind === "logo"
        ? project.logoPath
        : params.data.assetKind === "banner"
          ? project.bannerPath
          : project.tokenLogoPath;
    }
  }
  if (!objectPath) throw new HttpError(404, "PROJECT_ASSET_NOT_FOUND", "Project image not found.");
  const signedUrl = await createProjectAssetReadUrl(objectPath, project.id);
  res.setHeader("Cache-Control", isPublic ? "public, max-age=300" : "private, no-store");
  res.redirect(302, signedUrl);
});

router.get("/projects/:projectId/gallery/:index", async (req, res): Promise<void> => {
  const params = GetProjectGalleryImageParams.safeParse(req.params);
  if (!params.success) throw new HttpError(404, "PROJECT_ASSET_NOT_FOUND", "Project image not found.");
  const [project] = await db.select().from(projects).where(eq(projects.id, params.data.projectId)).limit(1);
  if (!project) throw new HttpError(404, "PROJECT_ASSET_NOT_FOUND", "Project image not found.");
  const publishedImages = (project.publishedSnapshot ?? projectInputFromRow(project)).projectImages ?? [];
  let objectPath: string | null = null;
  let isPublic = false;
  if (isPubliclyPublishedProject(project) && publishedImages[params.data.index]) {
    objectPath = publishedImages[params.data.index];
    isPublic = true;
  } else if (getRequestAuth(req).userId) {
    const account = await requireAccount(req);
    if (
      account.clerkUserId === project.ownerUserId
      || account.role === "admin"
      || account.role === "super_admin"
    ) {
      objectPath = project.projectImages[params.data.index] ?? null;
    }
  }
  if (!objectPath) throw new HttpError(404, "PROJECT_ASSET_NOT_FOUND", "Project image not found.");
  const signedUrl = await createProjectAssetReadUrl(objectPath, project.id);
  res.setHeader("Cache-Control", isPublic ? "public, max-age=300" : "private, no-store");
  res.redirect(302, signedUrl);
});

router.get("/projects/:projectId/documents/:index", async (req, res): Promise<void> => {
  const params = GetProjectDocumentParams.safeParse(req.params);
  if (!params.success) throw new HttpError(404, "PROJECT_ASSET_NOT_FOUND", "Project PDF not found.");
  const [project] = await db.select().from(projects).where(eq(projects.id, params.data.projectId)).limit(1);
  if (!project) throw new HttpError(404, "PROJECT_ASSET_NOT_FOUND", "Project PDF not found.");
  const publishedDocuments = (project.publishedSnapshot ?? projectInputFromRow(project)).projectDocuments ?? [];
  let objectPath: string | null = null;
  let isPublic = false;
  if (isPubliclyPublishedProject(project) && publishedDocuments[params.data.index]) {
    objectPath = publishedDocuments[params.data.index].objectPath;
    isPublic = true;
  } else if (getRequestAuth(req).userId) {
    const account = await requireAccount(req);
    if (account.clerkUserId === project.ownerUserId || account.role === "admin" || account.role === "super_admin") {
      objectPath = project.projectDocuments[params.data.index]?.objectPath ?? null;
    }
  }
  if (!objectPath) throw new HttpError(404, "PROJECT_ASSET_NOT_FOUND", "Project PDF not found.");
  const signedUrl = await createProjectAssetReadUrl(objectPath, project.id);
  res.setHeader("Cache-Control", isPublic ? "public, max-age=300" : "private, no-store");
  res.redirect(302, signedUrl);
});

export default router;
