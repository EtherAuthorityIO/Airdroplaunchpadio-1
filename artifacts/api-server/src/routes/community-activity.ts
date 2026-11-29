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
  COMMUNITY_ACTIVITY_POPUP_SECONDS,
  DEFAULT_COMMUNITY_ACTIVITY_SETTINGS,
  formatCommunityActivity,
} from "../lib/community-activity";
import { HttpError } from "../middlewares/errors";

const router: IRouter = Router();

function settingsPayload(settings?: typeof communityActivitySettings.$inferSelect) {
  return {
    publicEnabled: settings?.publicEnabled ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.publicEnabled,
    notificationsPerMinute: settings?.notificationsPerMinute ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.notificationsPerMinute,
    popupDurationSeconds: COMMUNITY_ACTIVITY_POPUP_SECONDS,
  };
}

function serializeActivity(activity: typeof communityActivities.$inferSelect) {
  return {
    id: activity.id,
    eventType: activity.eventType as "user_joined" | "task_completed" | "referral_reward_accrued" | "claim_verified" | "deposit_verified" | "withdrawal_verified",
    message: formatCommunityActivity(activity),
    countryName: activity.countryName,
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
  const config = settingsPayload(settings[0]);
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
  res.json(GetAdminCommunityActivitySettingsResponse.parse(settingsPayload(settings)));
});

router.put("/admin/community-activity/settings", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const parsed = UpdateAdminCommunityActivitySettingsBody.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, "INVALID_COMMUNITY_ACTIVITY_SETTINGS", "Choose public visibility and a notification rate of one, two, or three per minute.");
  }
  const updatedAt = new Date();
  const saved = await db.transaction(async (tx) => {
    const [row] = await tx.insert(communityActivitySettings).values({
      id: "primary",
      publicEnabled: parsed.data.publicEnabled,
      notificationsPerMinute: parsed.data.notificationsPerMinute,
      updatedBy: admin.clerkUserId,
      updatedAt,
    }).onConflictDoUpdate({
      target: communityActivitySettings.id,
      set: {
        publicEnabled: parsed.data.publicEnabled,
        notificationsPerMinute: parsed.data.notificationsPerMinute,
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
  res.json(UpdateAdminCommunityActivitySettingsResponse.parse(settingsPayload(saved)));
});

export default router;
