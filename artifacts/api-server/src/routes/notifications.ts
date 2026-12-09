import { Router, type IRouter } from "express";
import { and, count, desc, eq, isNull } from "drizzle-orm";
import { ListMyNotificationsResponse, MarkNotificationReadResponse } from "@workspace/api-zod";
import { dashboardAnnouncements, db, inAppNotifications } from "@workspace/db";
import { requireCompletedOnboarding } from "../lib/telegram-onboarding";
import { HttpError } from "../middlewares/errors";

export function createNotificationsRouter(database: typeof db = db): IRouter {
  const router: IRouter = Router();
  router.get("/notifications", async (req, res): Promise<void> => {
    const user = await requireCompletedOnboarding(req, database);
    const published = await database.select({
      id: dashboardAnnouncements.id,
      subject: dashboardAnnouncements.subject,
      body: dashboardAnnouncements.body,
    }).from(dashboardAnnouncements)
      .where(eq(dashboardAnnouncements.status, "published"));
    if (published.length) {
      await database.insert(inAppNotifications).values(published.map((announcement) => ({
        clerkUserId: user.clerkUserId,
        announcementId: announcement.id,
        subject: announcement.subject,
        body: announcement.body,
        kind: "announcement",
      }))).onConflictDoNothing({
        target: [inAppNotifications.announcementId, inAppNotifications.clerkUserId],
      });
    }
    const [unread] = await database.select({ total: count() }).from(inAppNotifications)
      .where(and(
        eq(inAppNotifications.clerkUserId, user.clerkUserId),
        isNull(inAppNotifications.readAt),
      ));
    const items = await database.select().from(inAppNotifications)
      .where(eq(inAppNotifications.clerkUserId, user.clerkUserId))
      .orderBy(desc(inAppNotifications.createdAt))
      .limit(100);
    res.json(ListMyNotificationsResponse.parse({
      items: items.map((item) => ({
        id: item.id,
        subject: item.subject,
        body: item.body,
        kind: item.kind,
        createdAt: item.createdAt.toISOString(),
        readAt: item.readAt?.toISOString() ?? null,
      })),
      unreadCount: Number(unread?.total ?? 0),
    }));
  });

  router.post("/notifications/:notificationId/read", async (req, res): Promise<void> => {
    const user = await requireCompletedOnboarding(req, database);
    const notificationId = req.params.notificationId;
    if (!/^[0-9a-f-]{36}$/i.test(notificationId)) {
      throw new HttpError(404, "NOTIFICATION_NOT_FOUND", "Notification not found.");
    }
    const readAt = new Date();
    const [updated] = await database.update(inAppNotifications)
      .set({ readAt })
      .where(and(
        eq(inAppNotifications.id, notificationId),
        eq(inAppNotifications.clerkUserId, user.clerkUserId),
        isNull(inAppNotifications.readAt),
      ))
      .returning();
    if (updated) {
      res.json(MarkNotificationReadResponse.parse({
        notificationId: updated.id,
        readAt: updated.readAt!.toISOString(),
      }));
      return;
    }
    const [existing] = await database.select().from(inAppNotifications)
      .where(and(
        eq(inAppNotifications.id, notificationId),
        eq(inAppNotifications.clerkUserId, user.clerkUserId),
      ))
      .limit(1);
    if (!existing?.readAt) {
      throw new HttpError(404, "NOTIFICATION_NOT_FOUND", "Notification not found.");
    }
    res.json(MarkNotificationReadResponse.parse({
      notificationId: existing.id,
      readAt: existing.readAt.toISOString(),
    }));
  });
  return router;
}

export default createNotificationsRouter();
