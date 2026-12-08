import { Router, type IRouter } from "express";
import { and, desc, eq, inArray, isNotNull, or } from "drizzle-orm";
import { getAuth } from "@clerk/express";
import {
  GetProjectAssetParams,
  GetProjectDocumentParams,
  GetProjectGalleryImageParams,
  ListPublicProjectsResponse,
} from "@workspace/api-zod";
import { campaignFundingMonitor, db, platformSettings, projectCampaigns, projects } from "@workspace/db";
import { createProjectAssetReadUrl } from "../../lib/project-asset-storage";
import { requireAccount } from "../../lib/authz";
import { prioritizeCampaigns, type CampaignSortMode } from "../../lib/campaign-priority";
import { HttpError } from "../../middlewares/errors";

const router: IRouter = Router();

function isPublicProject(project: typeof projects.$inferSelect): boolean {
  return project.isEnabled && project.isPubliclyVisible && !project.isLocked && project.publishedSnapshot !== null;
}

router.get("/projects", async (_req, res): Promise<void> => {
  const rows = await db.select().from(projects)
    .where(and(
      eq(projects.isEnabled, true),
      eq(projects.isPubliclyVisible, true),
      eq(projects.isLocked, false),
      isNotNull(projects.publishedSnapshot),
    ))
    .orderBy(desc(projects.updatedAt));
  const projectIds = rows.map((project) => project.id);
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
      if (!project.publishedSnapshot) return [];
      const projectSnapshot = project.publishedSnapshot;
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
        ...projectSnapshot,
        companyName: projectSnapshot.companyName ?? null,
        category: projectSnapshot.category ?? null,
        projectImages: projectSnapshot.projectImages ?? [],
        projectDocuments: (projectSnapshot.projectDocuments ?? []).map(({ id, fileName, size }) => ({ id, fileName, size })),
        tokenDeployed: projectSnapshot.tokenDeployed ?? Boolean(projectSnapshot.tokenContractAddress?.trim()),
        documentationUrl: projectSnapshot.documentationUrl ?? null,
        isFeatured: project.isFeatured,
        isVerified: project.isVerified,
        adminLabels: project.adminLabels,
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
  const snapshot = project.publishedSnapshot;
  const publishedPath = params.data.assetKind === "logo" ? snapshot?.logoPath : snapshot?.bannerPath;
  let objectPath: string | null = null;
  let isPublic = false;
  if (isPublicProject(project) && publishedPath) {
    objectPath = publishedPath;
    isPublic = true;
  } else if (getAuth(req).userId) {
    const account = await requireAccount(req);
    if (
      account.clerkUserId === project.ownerUserId
      || account.role === "admin"
      || account.role === "super_admin"
    ) {
      objectPath = params.data.assetKind === "logo" ? project.logoPath : project.bannerPath;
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
  const publishedImages = project.publishedSnapshot?.projectImages ?? [];
  let objectPath: string | null = null;
  let isPublic = false;
  if (isPublicProject(project) && project.isPubliclyVisible && publishedImages[params.data.index]) {
    objectPath = publishedImages[params.data.index];
    isPublic = true;
  } else if (getAuth(req).userId) {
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
  const publishedDocuments = project.publishedSnapshot?.projectDocuments ?? [];
  let objectPath: string | null = null;
  let isPublic = false;
  if (isPublicProject(project) && publishedDocuments[params.data.index]) {
    objectPath = publishedDocuments[params.data.index].objectPath;
    isPublic = true;
  } else if (getAuth(req).userId) {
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
