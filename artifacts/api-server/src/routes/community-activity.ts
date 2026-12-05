import { Router, type IRouter } from "express";
import { and, desc, eq, gte } from "drizzle-orm";
import {
  GetAdminCommunityActivitySettingsResponse,
  ListCommunityActivitiesResponse,
  UpdateAdminCommunityActivitySettingsBody,
  UpdateAdminCommunityActivitySettingsResponse,
} from "@workspace/api-zod";
import { adminActivity, communityActivities, communityActivitySettings, db } from "@workspace/db";
import { requireAdmin } from "../lib/authz";
import {
  countryCodeFromName,
  DEFAULT_COMMUNITY_ACTIVITY_SETTINGS,
  formatCommunityActivity,
} from "../lib/community-activity";
import { HttpError } from "../middlewares/errors";

const router: IRouter = Router();

function publicSettingsPayload(settings?: typeof communityActivitySettings.$inferSelect) {
  return {
    publicEnabled: settings?.publicEnabled ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.publicEnabled,
    notificationsPerMinute: settings?.notificationsPerMinute ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.notificationsPerMinute,
    minimumIntervalSeconds: settings?.minimumIntervalSeconds ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.minimumIntervalSeconds,
    popupDurationSeconds: settings?.popupDurationSeconds ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.popupDurationSeconds,
    maxSimultaneousPopups: settings?.maxSimultaneousPopups ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.maxSimultaneousPopups,
  };
}

function adminSettingsPayload(settings?: typeof communityActivitySettings.$inferSelect) {
  return {
    ...publicSettingsPayload(settings),
    enabledEventTypes: settings?.enabledEventTypes ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.enabledEventTypes,
  };
}

function serializeActivity(activity: typeof communityActivities.$inferSelect) {
  return {
    id: activity.id,
    eventType: activity.eventType as "user_joined" | "task_completed" | "referral_reward_accrued" | "claim_verified" | "deposit_verified" | "withdrawal_verified",
    message: formatCommunityActivity(activity),
    countryName: activity.countryName,
    countryCode: activity.countryCode ?? countryCodeFromName(activity.countryName),
    createdAt: activity.createdAt.toISOString(),
  };
}

router.get("/community/activities", async (req, res): Promise<void> => {
  const now = new Date();
  const [settings, items, popupEvents] = await Promise.all([
    db.select().from(communityActivitySettings).where(eq(communityActivitySettings.id, "primary")).limit(1),
    db.select().from(communityActivities).orderBy(desc(communityActivities.createdAt)).limit(20),
    db.select().from(communityActivities).where(and(
      eq(communityActivities.popupStatus, "published"),
      gte(communityActivities.popupPublishedAt, new Date(now.getTime() - 10_000)),
    )).orderBy(desc(communityActivities.popupPublishedAt)).limit(3),
  ]);
  const config = publicSettingsPayload(settings[0]);
  res.json(ListCommunityActivitiesResponse.parse({
    ...config,
    items: items.map(serializeActivity),
    popupEvents: config.publicEnabled ? popupEvents.map(serializeActivity) : [],
  }));
});

router.get("/admin/community-activity/settings", async (req, res): Promise<void> => {
  await requireAdmin(req);
  const [settings] = await db.select().from(communityActivitySettings)
    .where(eq(communityActivitySettings.id, "primary"))
    .limit(1);
  res.json(GetAdminCommunityActivitySettingsResponse.parse(adminSettingsPayload(settings)));
});

router.put("/admin/community-activity/settings", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const parsed = UpdateAdminCommunityActivitySettingsBody.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, "INVALID_COMMUNITY_ACTIVITY_SETTINGS", "Choose supported event types, a rate of one to three per minute, an interval of 1 to 60 seconds, a duration of 5 to 7 seconds, and a simultaneous limit of one to three.");
  }
  const updatedAt = new Date();
  const saved = await db.transaction(async (tx) => {
    const [row] = await tx.insert(communityActivitySettings).values({
      id: "primary",
      publicEnabled: parsed.data.publicEnabled,
      notificationsPerMinute: parsed.data.notificationsPerMinute,
      enabledEventTypes: parsed.data.enabledEventTypes,
      minimumIntervalSeconds: parsed.data.minimumIntervalSeconds,
      popupDurationSeconds: parsed.data.popupDurationSeconds,
      maxSimultaneousPopups: parsed.data.maxSimultaneousPopups,
      updatedBy: admin.clerkUserId,
      updatedAt,
    }).onConflictDoUpdate({
      target: communityActivitySettings.id,
      set: {
        publicEnabled: parsed.data.publicEnabled,
        notificationsPerMinute: parsed.data.notificationsPerMinute,
        enabledEventTypes: parsed.data.enabledEventTypes,
        minimumIntervalSeconds: parsed.data.minimumIntervalSeconds,
        popupDurationSeconds: parsed.data.popupDurationSeconds,
        maxSimultaneousPopups: parsed.data.maxSimultaneousPopups,
        updatedBy: admin.clerkUserId,
        updatedAt,
      },
    }).returning();
    if (!row) throw new HttpError(500, "COMMUNITY_ACTIVITY_SETTINGS_SAVE_FAILED", "The activity settings could not be saved.");
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: "community_activity_settings_updated",
      targetId: "primary",
    });
    return row;
  });
  res.json(UpdateAdminCommunityActivitySettingsResponse.parse(adminSettingsPayload(saved)));
});

export default router;
