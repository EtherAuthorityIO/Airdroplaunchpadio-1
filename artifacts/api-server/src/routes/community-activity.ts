import { Router, type IRouter } from "express";
import { and, desc, eq, gte, inArray } from "drizzle-orm";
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
import { LIVE_ACTIVITY_WINDOW_MS, selectCommunityFallback } from "../lib/community-activity-fallback";

function publicSettingsPayload(settings?: typeof communityActivitySettings.$inferSelect) {
  return {
    publicEnabled: settings?.publicEnabled ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.publicEnabled,
    notificationsPerMinute: settings?.notificationsPerMinute ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.notificationsPerMinute,
    enabledEventTypes: settings?.enabledEventTypes ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.enabledEventTypes,
    popupDurationSeconds: settings?.popupDurationSeconds ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.popupDurationSeconds,
    minimumIntervalSeconds: settings?.minimumIntervalSeconds ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.minimumIntervalSeconds,
  };
}

function adminSettingsPayload(settings?: typeof communityActivitySettings.$inferSelect) {
  return {
    ...publicSettingsPayload(settings),
    enabledEventTypes: settings?.enabledEventTypes ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.enabledEventTypes,
    minimumIntervalSeconds: settings?.minimumIntervalSeconds ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.minimumIntervalSeconds,
    maxSimultaneousPopups: settings?.maxSimultaneousPopups ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.maxSimultaneousPopups,
  };
}

function serializeActivity(activity: typeof communityActivities.$inferSelect) {
  return {
    id: activity.id,
    eventType: activity.eventType as (typeof DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.enabledEventTypes)[number],
    message: formatCommunityActivity(activity),
    countryName: activity.countryName,
    countryCode: activity.countryCode ?? countryCodeFromName(activity.countryName),
    createdAt: activity.createdAt.toISOString(),
  };
}

export function createCommunityActivityRouter(database: typeof db = db): IRouter {
  const router: IRouter = Router();

  router.get("/community/activities", async (_req, res): Promise<void> => {
    const now = new Date();
    const [settings] = await database.select().from(communityActivitySettings).where(eq(communityActivitySettings.id, "primary")).limit(1);
    const config = publicSettingsPayload(settings);
    const liveSince = new Date(now.getTime() - LIVE_ACTIVITY_WINDOW_MS);
    const [items, popupEvents, liveActivity] = await Promise.all([
      database.select().from(communityActivities).orderBy(desc(communityActivities.createdAt)).limit(20),
      database.select().from(communityActivities).where(and(
        eq(communityActivities.popupStatus, "published"),
        gte(communityActivities.popupPublishedAt, new Date(now.getTime() - 10_000)),
        gte(communityActivities.createdAt, liveSince),
        inArray(communityActivities.eventType, [...config.enabledEventTypes]),
      )).orderBy(desc(communityActivities.popupPublishedAt)).limit(3),
      database.select({ id: communityActivities.id }).from(communityActivities).where(and(
        gte(communityActivities.createdAt, liveSince),
        inArray(communityActivities.eventType, [...config.enabledEventTypes]),
      )).limit(1),
    ]);
    const mode = !config.publicEnabled ? "paused" : liveActivity.length ? "live" : "fallback";
    res.setHeader("Cache-Control", "no-store");
    res.json(ListCommunityActivitiesResponse.parse({
      ...config,
      mode,
      fallbackEvents: mode === "fallback" ? selectCommunityFallback(items.map(serializeActivity), config.enabledEventTypes) : [],
      items: items.map(serializeActivity),
      popupEvents: config.publicEnabled ? popupEvents.map(serializeActivity) : [],
    }));
  });

  router.get("/admin/community-activity/settings", async (req, res): Promise<void> => {
    await requireAdmin(req, database);
    const [settings] = await database.select().from(communityActivitySettings)
      .where(eq(communityActivitySettings.id, "primary"))
      .limit(1);
    res.json(GetAdminCommunityActivitySettingsResponse.parse(adminSettingsPayload(settings)));
  });

  router.put("/admin/community-activity/settings", async (req, res): Promise<void> => {
    const admin = await requireAdmin(req, database);
    const parsed = UpdateAdminCommunityActivitySettingsBody.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, "INVALID_COMMUNITY_ACTIVITY_SETTINGS", "Choose supported event types, a rate of one to three per minute, spacing of 1 to 60 seconds, a duration of 5 or 6 seconds, and one to three simultaneous pop-ups.");
    }
    const updatedAt = new Date();
    const saved = await database.transaction(async (tx) => {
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

  return router;
}

export default createCommunityActivityRouter();
