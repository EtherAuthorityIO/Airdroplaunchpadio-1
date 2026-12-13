import { Router, type IRouter } from "express";
import { and, desc, eq } from "drizzle-orm";
import {
  GetAdminOfficialCampaignResponse,
  GetOfficialCampaignResponse,
  PublishOfficialCampaignAnnouncementBody,
  PublishOfficialCampaignAnnouncementResponse,
  SaveAdminOfficialCampaignBody,
  SaveAdminOfficialCampaignResponse,
  UpdateAdminOfficialCampaignControlsBody,
  UpdateAdminOfficialCampaignControlsResponse,
  UpdateOfficialCampaignAnnouncementBody,
  UpdateOfficialCampaignAnnouncementParams,
  UpdateOfficialCampaignAnnouncementResponse,
} from "@workspace/api-zod";
import {
  adminActivity,
  campaignFundingMonitor,
  db,
  officialCampaignAnnouncements,
  officialCampaignSettings,
  projectCampaigns,
  type ProjectCampaign,
} from "@workspace/db";
import { requireAdmin } from "../../lib/authz";
import { normalizeCampaignTasks } from "../../lib/campaign-tasks";
import { campaignInputFromRow } from "../../lib/project-desk";
import { getBlockchainNetwork } from "../../lib/blockchain";
import { getDiscoveryStatus } from "../../lib/discovery";
import { HttpError } from "../../middlewares/errors";

const router: IRouter = Router();
const OFFICIAL_CAMPAIGN_ID = "primary";
const OFFICIAL_CAMPAIGN_NAME = "Airdrop Launchpad";
const OFFICIAL_TOKEN_SYMBOL = "ALC";
const EMPTY_OFFICIAL_CAMPAIGN_SETTINGS = {
  id: OFFICIAL_CAMPAIGN_ID,
  campaignId: null,
  website: "",
  socialLinks: [],
  updatedBy: null,
};
const TASKS_REQUIRING_HTTP_LINK = new Set([
  "telegram_channel",
  "telegram_group",
  "x",
  "instagram",
  "facebook",
  "medium",
  "youtube",
  "discord",
  "tiktok",
  "website_visit",
]);

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

async function getSettings() {
  const [settings] = await db.select().from(officialCampaignSettings)
    .where(eq(officialCampaignSettings.id, OFFICIAL_CAMPAIGN_ID))
    .limit(1);
  if (!settings) {
    throw new HttpError(503, "OFFICIAL_CAMPAIGN_UNAVAILABLE", "The official campaign settings are not initialized.");
  }
  return settings;
}

async function getCampaign(campaignId: string | null) {
  if (!campaignId) return null;
  const [campaign] = await db.select().from(projectCampaigns).where(and(
    eq(projectCampaigns.id, campaignId),
    eq(projectCampaigns.isOfficial, true),
  )).limit(1);
  return campaign ?? null;
}

async function getAnnouncements(includeUnpublished: boolean) {
  return db.select().from(officialCampaignAnnouncements)
    .where(includeUnpublished ? undefined : eq(officialCampaignAnnouncements.isPublished, true))
    .orderBy(desc(officialCampaignAnnouncements.createdAt))
    .limit(100);
}

function announcementRecord(item: typeof officialCampaignAnnouncements.$inferSelect) {
  return {
    id: item.id,
    title: item.title,
    body: item.body,
    isPublished: item.isPublished,
    publishedAt: item.publishedAt,
    createdAt: item.createdAt,
  };
}

function campaignSnapshot(campaign: ProjectCampaign) {
  return {
    ...campaignInputFromRow(campaign),
    name: OFFICIAL_CAMPAIGN_NAME,
    tokenSymbol: OFFICIAL_TOKEN_SYMBOL,
    id: campaign.id,
  };
}

function statusFor(campaign: ProjectCampaign | null, completedAt: Date | null): "unconfigured" | "active" | "upcoming" | "completed" | "paused" {
  if (!campaign) return "unconfigured";
  if (completedAt) return "completed";
  if (!campaign.isEnabled || campaign.isLocked || !campaign.publishedSnapshot) return "paused";
  const now = Date.now();
  if (now >= campaign.endsAt.getTime()) return "completed";
  if (now < campaign.startsAt.getTime()) return "upcoming";
  return "active";
}

export function publicCampaign(campaign: ProjectCampaign | null, fundingCompletedAt: Date | null) {
  if (!campaign?.publishedSnapshot) return null;
  const snapshot = campaign.publishedSnapshot;
  const startsAt = new Date(snapshot.startsAt as string);
  const endsAt = new Date(snapshot.endsAt as string);
  const fundingExhausted = Boolean(fundingCompletedAt);
  const status = fundingExhausted || Date.now() >= endsAt.getTime()
    ? "completed"
    : Date.now() < startsAt.getTime()
      ? "upcoming"
      : "active";
  const snapshotAirdropType = snapshot.airdropType;
  const airdropType = snapshotAirdropType === "testnet" || snapshotAirdropType === "mainnet"
    ? snapshotAirdropType
    : campaign.airdropType === "testnet" || campaign.airdropType === "mainnet"
      ? campaign.airdropType
      : null;
  return {
    id: campaign.id,
    name: OFFICIAL_CAMPAIGN_NAME,
    description: snapshot.description,
    startsAt: snapshot.startsAt,
    endsAt: snapshot.endsAt,
    timezone: snapshot.timezone ?? campaign.timezone ?? null,
    campaignInstructions: snapshot.campaignInstructions ?? campaign.campaignInstructions ?? null,
    eligibilityConditions: snapshot.eligibilityConditions ?? campaign.eligibilityConditions ?? null,
    participationLimit: snapshot.participationLimit ?? campaign.participationLimit ?? null,
    network: snapshot.network,
    airdropType,
    tokenSymbol: OFFICIAL_TOKEN_SYMBOL,
    tasks: snapshot.tasks,
    referralRewardAmount: snapshot.referralRewardAmount ?? "0",
    referralRewardDetails: snapshot.referralRewardDetails ?? null,
    tokenDistributionDetails: snapshot.tokenDistributionDetails,
    gasPayer: snapshot.gasPayer,
    status,
    discoveryStatus: getDiscoveryStatus({
      startsAt,
      endsAt,
      enabled: campaign.isEnabled && !campaign.isLocked,
      statusOverride: campaign.statusOverride === "inactive" || campaign.statusOverride === "complete"
        ? campaign.statusOverride
        : null,
      fundingCompletedAt,
    }),
    fundingExhausted,
    displayOrder: 0,
  };
}

function adminCampaign(campaign: ProjectCampaign | null) {
  if (!campaign) return null;
  return {
    ...campaignInputFromRow(campaign),
    name: OFFICIAL_CAMPAIGN_NAME,
    id: campaign.id,
    status: campaign.status,
    isEnabled: campaign.isEnabled,
    isLocked: campaign.isLocked,
  };
}

async function adminResponse() {
  const settings = await getSettings();
  const campaign = await getCampaign(settings.campaignId);
  const announcements = await getAnnouncements(true);
  return GetAdminOfficialCampaignResponse.parse({
    name: OFFICIAL_CAMPAIGN_NAME,
    tokenSymbol: OFFICIAL_TOKEN_SYMBOL,
    campaign: adminCampaign(campaign),
    isEnabled: Boolean(campaign?.isEnabled && !campaign.isLocked),
    website: settings.website,
    socialLinks: settings.socialLinks,
    announcements: announcements.map(announcementRecord),
  });
}

export async function initializeOfficialCampaignSettings(
  database: Pick<typeof db, "insert"> = db,
): Promise<void> {
  await database.insert(officialCampaignSettings)
    .values(EMPTY_OFFICIAL_CAMPAIGN_SETTINGS)
    .onConflictDoNothing();
}

router.get("/official-campaign", async (_req, res): Promise<void> => {
  const settings = await getSettings();
  const campaign = await getCampaign(settings.campaignId);
  const [funding] = campaign
    ? await db.select({ completedAt: campaignFundingMonitor.completedAt }).from(campaignFundingMonitor)
      .where(eq(campaignFundingMonitor.campaignId, campaign.id)).limit(1)
    : [];
  const announcements = await getAnnouncements(false);
  res.json(GetOfficialCampaignResponse.parse({
    name: OFFICIAL_CAMPAIGN_NAME,
    tokenSymbol: OFFICIAL_TOKEN_SYMBOL,
    campaign: publicCampaign(campaign, funding?.completedAt ?? null),
    isEnabled: Boolean(campaign?.isEnabled && !campaign.isLocked),
    status: statusFor(campaign, funding?.completedAt ?? null),
    website: settings.website.trim() || null,
    socialLinks: settings.socialLinks,
    announcements: announcements.map(announcementRecord),
  }));
});

router.get("/admin/official-campaign", async (req, res): Promise<void> => {
  await requireAdmin(req);
  res.json(await adminResponse());
});

router.post("/admin/official-campaign/initialize", async (req, res): Promise<void> => {
  await requireAdmin(req);
  await initializeOfficialCampaignSettings();
  res.json(await adminResponse());
});

router.put("/admin/official-campaign", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const parsed = SaveAdminOfficialCampaignBody.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, "INVALID_OFFICIAL_CAMPAIGN", "Complete the required official campaign fields.");
  }
  if (parsed.data.campaign.endsAt.getTime() <= parsed.data.campaign.startsAt.getTime()) {
    throw new HttpError(400, "INVALID_CAMPAIGN_DATES", "Campaign end time must be after its start time.");
  }
  const description = parsed.data.campaign.description.trim();
  const tokenDistributionDetails = parsed.data.campaign.tokenDistributionDetails.trim();
  const submittedTasks = parsed.data.campaign.tasks.map((task) => ({
    ...task,
    name: task.name.trim(),
    instructions: task.instructions.trim(),
    url: task.url?.trim() || null,
  }));
  if (description.length < 20 || tokenDistributionDetails.length < 10
    || submittedTasks.some((task) => !task.name || !task.instructions)) {
    throw new HttpError(400, "INVALID_OFFICIAL_CAMPAIGN", "Add a meaningful description, distribution details, and complete task instructions.");
  }
  const network = getBlockchainNetwork(parsed.data.campaign.network);
  if (!network) {
    throw new HttpError(400, "UNSUPPORTED_BLOCKCHAIN_NETWORK", "Choose one of the supported blockchain networks.");
  }
  const website = parsed.data.website.trim();
  const socialLinks = parsed.data.socialLinks.map((link) => ({ label: link.label.trim(), url: link.url.trim() }));
  if (website && !isHttpUrl(website)) {
    throw new HttpError(400, "INVALID_OFFICIAL_WEBSITE", "Use an http or https website URL, or leave the field blank.");
  }
  if (socialLinks.some((link) => !link.label || !isHttpUrl(link.url))) {
    throw new HttpError(400, "INVALID_OFFICIAL_SOCIAL_LINK", "Each social link needs a label and an http or https URL.");
  }
  if (submittedTasks.some((task) => (
    (TASKS_REQUIRING_HTTP_LINK.has(task.type) && !task.url?.trim())
    || (task.url && !isHttpUrl(task.url))
  ))) {
    throw new HttpError(400, "INVALID_OFFICIAL_TASK_LINK", "Every social or website task needs a valid http or https link.");
  }

  const settings = await getSettings();
  const existing = await getCampaign(settings.campaignId);
  const updatedAt = new Date();
  const tasks = normalizeCampaignTasks(submittedTasks, existing?.tasks ?? []);
  const campaignFields = {
    projectId: null,
    ownerUserId: admin.clerkUserId,
    isOfficial: true,
    name: OFFICIAL_CAMPAIGN_NAME,
    description,
    startsAt: parsed.data.campaign.startsAt,
    endsAt: parsed.data.campaign.endsAt,
    network: network.name,
    airdropType: parsed.data.campaign.airdropType ?? null,
    campaignContractAddress: parsed.data.campaign.campaignContractAddress?.trim() || null,
    tokenSymbol: OFFICIAL_TOKEN_SYMBOL,
    tasks,
    referralRewardAmount: parsed.data.campaign.referralRewardAmount,
    referralRewardDetails: parsed.data.campaign.referralRewardDetails?.trim() || null,
    tokenDistributionDetails,
    gasPayer: parsed.data.campaign.gasPayer,
    status: "approved",
    isEnabled: existing?.isEnabled ?? false,
    isLocked: false,
    reviewReason: null,
    submittedAt: updatedAt,
    reviewedBy: admin.clerkUserId,
    reviewedAt: updatedAt,
    updatedAt,
  } as const;

  const saved = await db.transaction(async (tx) => {
    let campaign: ProjectCampaign;
    if (existing) {
      const [updated] = await tx.update(projectCampaigns).set({
        ...campaignFields,
        publishedSnapshot: {
          name: OFFICIAL_CAMPAIGN_NAME,
          description: campaignFields.description,
          startsAt: campaignFields.startsAt.toISOString(),
          endsAt: campaignFields.endsAt.toISOString(),
          network: campaignFields.network,
          airdropType: campaignFields.airdropType,
          campaignContractAddress: campaignFields.campaignContractAddress,
          tokenSymbol: OFFICIAL_TOKEN_SYMBOL,
          tasks,
          referralRewardAmount: campaignFields.referralRewardAmount,
          referralRewardDetails: campaignFields.referralRewardDetails,
          tokenDistributionDetails: campaignFields.tokenDistributionDetails,
          gasPayer: campaignFields.gasPayer,
        },
      }).where(and(
        eq(projectCampaigns.id, existing.id),
        eq(projectCampaigns.updatedAt, existing.updatedAt),
      )).returning();
      if (!updated) {
        throw new HttpError(409, "OFFICIAL_CAMPAIGN_CONFLICT", "The official campaign changed while it was being saved. Refresh and try again.");
      }
      campaign = updated;
    } else {
      const [created] = await tx.insert(projectCampaigns).values({
        ...campaignFields,
        publishedSnapshot: {
          name: OFFICIAL_CAMPAIGN_NAME,
          description: campaignFields.description,
          startsAt: campaignFields.startsAt.toISOString(),
          endsAt: campaignFields.endsAt.toISOString(),
          network: campaignFields.network,
          airdropType: campaignFields.airdropType,
          campaignContractAddress: campaignFields.campaignContractAddress,
          tokenSymbol: OFFICIAL_TOKEN_SYMBOL,
          tasks,
          referralRewardAmount: campaignFields.referralRewardAmount,
          referralRewardDetails: campaignFields.referralRewardDetails,
          tokenDistributionDetails: campaignFields.tokenDistributionDetails,
          gasPayer: campaignFields.gasPayer,
        },
      }).returning();
      campaign = created;
    }

    await tx.update(officialCampaignSettings).set({
      campaignId: campaign.id,
      website,
      socialLinks,
      updatedBy: admin.clerkUserId,
      updatedAt,
    }).where(eq(officialCampaignSettings.id, OFFICIAL_CAMPAIGN_ID));
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: existing ? "official_campaign_updated" : "official_campaign_created",
      targetId: campaign.id,
    });
    return campaign;
  });

  if (!saved) throw new HttpError(500, "OFFICIAL_CAMPAIGN_SAVE_FAILED", "The official campaign could not be saved.");
  res.json(await adminResponse());
});

router.patch("/admin/official-campaign/controls", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const parsed = UpdateAdminOfficialCampaignControlsBody.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, "INVALID_OFFICIAL_CAMPAIGN_CONTROLS", "Choose whether to enable or pause the official campaign.");
  }
  const settings = await getSettings();
  const campaign = await getCampaign(settings.campaignId);
  if (!campaign?.publishedSnapshot) {
    throw new HttpError(409, "OFFICIAL_CAMPAIGN_NOT_CONFIGURED", "Save the official campaign configuration before enabling it.");
  }
  if (parsed.data.isEnabled && campaign.publishedSnapshot.gasPayer !== "user") {
    throw new HttpError(409, "CAMPAIGN_GAS_PAYER_UNSUPPORTED", "The official campaign must use participant-paid gas before it can be enabled.");
  }
  if (parsed.data.isEnabled && campaign.endsAt.getTime() <= Date.now()) {
    throw new HttpError(409, "OFFICIAL_CAMPAIGN_DATES_EXPIRED", "Update the campaign end time before enabling this expired campaign.");
  }
  const [funding] = await db.select().from(campaignFundingMonitor)
    .where(eq(campaignFundingMonitor.campaignId, campaign.id))
    .limit(1);
  if (parsed.data.isEnabled && funding?.completedAt && funding.balanceStatus !== "connected") {
    throw new HttpError(409, "CAMPAIGN_FUNDING_NOT_RESTORED", "The official campaign cannot be enabled until a live funding check confirms enough tokens for at least one eligible participant.");
  }
  const updatedAt = new Date();
  const saved = await db.transaction(async (tx) => {
    const [updated] = await tx.update(projectCampaigns).set({
      isEnabled: parsed.data.isEnabled,
      isLocked: false,
      updatedAt,
    }).where(and(
      eq(projectCampaigns.id, campaign.id),
      eq(projectCampaigns.updatedAt, campaign.updatedAt),
    )).returning();
    if (!updated) return null;
    if (parsed.data.isEnabled && funding?.completedAt) {
      await tx.update(campaignFundingMonitor).set({ completedAt: null, updatedAt })
        .where(eq(campaignFundingMonitor.campaignId, campaign.id));
    }
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: parsed.data.isEnabled ? "official_campaign_enabled" : "official_campaign_paused",
      targetId: campaign.id,
    });
    return updated;
  });
  if (!saved) {
    throw new HttpError(409, "OFFICIAL_CAMPAIGN_CONFLICT", "The official campaign changed while its status was being updated. Refresh and try again.");
  }
  res.json(await UpdateAdminOfficialCampaignControlsResponse.parse(await adminResponse()));
});

router.post("/admin/official-campaign/announcements", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const parsed = PublishOfficialCampaignAnnouncementBody.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, "INVALID_OFFICIAL_CAMPAIGN_ANNOUNCEMENT", "Enter an announcement title and message.");
  }
  const title = parsed.data.title.trim();
  const body = parsed.data.body.trim();
  if (!title || !body) {
    throw new HttpError(400, "INVALID_OFFICIAL_CAMPAIGN_ANNOUNCEMENT", "Enter a non-empty announcement title and message.");
  }
  const publishedAt = new Date();
  const announcement = await db.transaction(async (tx) => {
    const [created] = await tx.insert(officialCampaignAnnouncements).values({
      title,
      body,
      isPublished: true,
      publishedAt,
      createdBy: admin.clerkUserId,
    }).returning();
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: "official_campaign_announcement_published",
      targetId: created.id,
    });
    return created;
  });
  res.status(201).json(PublishOfficialCampaignAnnouncementResponse.parse(announcementRecord(announcement)));
});

router.patch("/admin/official-campaign/announcements/:announcementId", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const params = UpdateOfficialCampaignAnnouncementParams.safeParse(req.params);
  const parsed = UpdateOfficialCampaignAnnouncementBody.safeParse(req.body);
  if (!params.success) {
    throw new HttpError(404, "OFFICIAL_CAMPAIGN_ANNOUNCEMENT_NOT_FOUND", "Announcement not found.");
  }
  if (!parsed.success) {
    throw new HttpError(400, "INVALID_OFFICIAL_CAMPAIGN_ANNOUNCEMENT", "Choose whether the announcement should be visible.");
  }
  const announcement = await db.transaction(async (tx) => {
    const [updated] = await tx.update(officialCampaignAnnouncements).set({
      isPublished: parsed.data.isPublished,
      publishedAt: parsed.data.isPublished ? new Date() : null,
      updatedAt: new Date(),
    }).where(eq(officialCampaignAnnouncements.id, params.data.announcementId)).returning();
    if (!updated) return null;
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: parsed.data.isPublished ? "official_campaign_announcement_published" : "official_campaign_announcement_hidden",
      targetId: updated.id,
    });
    return updated;
  });
  if (!announcement) {
    throw new HttpError(404, "OFFICIAL_CAMPAIGN_ANNOUNCEMENT_NOT_FOUND", "Announcement not found.");
  }
  res.json(UpdateOfficialCampaignAnnouncementResponse.parse(announcementRecord(announcement)));
});

export default router;
