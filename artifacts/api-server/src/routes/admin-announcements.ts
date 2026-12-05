import { Router, type IRouter } from "express";
import { and, desc, eq } from "drizzle-orm";
import {
  CreateAdminDashboardAnnouncementBody,
  CreateAdminDashboardAnnouncementResponse,
  DeleteAdminDashboardAnnouncementParams,
  DeleteAdminDashboardAnnouncementResponse,
  ListAdminDashboardAnnouncementsResponse,
  PublishAdminDashboardAnnouncementParams,
  PublishAdminDashboardAnnouncementResponse,
  UpdateAdminDashboardAnnouncementBody,
  UpdateAdminDashboardAnnouncementParams,
  UpdateAdminDashboardAnnouncementResponse,
} from "@workspace/api-zod";
import { adminActivity, appUsers, dashboardAnnouncements, db, inAppNotifications } from "@workspace/db";
import { requireAdmin } from "../lib/authz";
import { HttpError } from "../middlewares/errors";

const RECIPIENT_BATCH_SIZE = 500;

function announcementView(announcement: typeof dashboardAnnouncements.$inferSelect) {
  return {
    id: announcement.id,
    subject: announcement.subject,
    body: announcement.body,
    status: announcement.status,
    createdAt: announcement.createdAt.toISOString(),
    updatedAt: announcement.updatedAt.toISOString(),
    publishedAt: announcement.publishedAt?.toISOString() ?? null,
  };
}

function normalizedContent(subject: string, body: string) {
  const normalizedSubject = subject.trim();
  const normalizedBody = body.trim();
  if (!normalizedSubject || !normalizedBody) {
    throw new HttpError(400, "INVALID_DASHBOARD_ANNOUNCEMENT", "Enter both an announcement title and message.");
  }
  return { subject: normalizedSubject, body: normalizedBody };
}

async function createInboxCopies(
  executor: Pick<typeof db, "insert"> | Parameters<Parameters<typeof db.transaction>[0]>[0],
  announcement: typeof dashboardAnnouncements.$inferSelect,
  userIds: string[],
): Promise<void> {
  for (let offset = 0; offset < userIds.length; offset += RECIPIENT_BATCH_SIZE) {
    const recipients = userIds.slice(offset, offset + RECIPIENT_BATCH_SIZE);
    if (!recipients.length) continue;
    await executor.insert(inAppNotifications).values(recipients.map((clerkUserId) => ({
      clerkUserId,
      announcementId: announcement.id,
      subject: announcement.subject,
      body: announcement.body,
      kind: "announcement",
    }))).onConflictDoNothing({
      target: [inAppNotifications.announcementId, inAppNotifications.clerkUserId],
    });
  }
}

export function createAdminAnnouncementsRouter(database: typeof db = db): IRouter {
  const router: IRouter = Router();

  router.get("/admin/dashboard-announcements", async (req, res): Promise<void> => {
    await requireAdmin(req, database);
    const rows = await database.select().from(dashboardAnnouncements)
      .orderBy(desc(dashboardAnnouncements.updatedAt));
    res.json(ListAdminDashboardAnnouncementsResponse.parse({
      items: rows.map(announcementView),
    }));
  });

  router.post("/admin/dashboard-announcements", async (req, res): Promise<void> => {
    const admin = await requireAdmin(req, database);
    const parsed = CreateAdminDashboardAnnouncementBody.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, "INVALID_DASHBOARD_ANNOUNCEMENT", "Review the announcement title and message.");
    }
    const content = normalizedContent(parsed.data.subject, parsed.data.body);
    const announcement = await database.transaction(async (tx) => {
      const [created] = await tx.insert(dashboardAnnouncements).values({
        createdBy: admin.clerkUserId,
        ...content,
      }).returning();
      if (!created) {
        throw new HttpError(500, "DASHBOARD_ANNOUNCEMENT_UNAVAILABLE", "The announcement draft could not be saved.");
      }
      await tx.insert(adminActivity).values({
        actorUserId: admin.clerkUserId,
        action: "dashboard_announcement_created",
        targetId: created.id,
      });
      return created;
    });
    res.status(201).json(CreateAdminDashboardAnnouncementResponse.parse(announcementView(announcement)));
  });

  router.put("/admin/dashboard-announcements/:announcementId", async (req, res): Promise<void> => {
    const admin = await requireAdmin(req, database);
    const params = UpdateAdminDashboardAnnouncementParams.safeParse(req.params);
    const parsed = UpdateAdminDashboardAnnouncementBody.safeParse(req.body);
    if (!params.success) {
      throw new HttpError(404, "DASHBOARD_ANNOUNCEMENT_NOT_FOUND", "Announcement not found.");
    }
    if (!parsed.success) {
      throw new HttpError(400, "INVALID_DASHBOARD_ANNOUNCEMENT", "Review the announcement title and message.");
    }
    const content = normalizedContent(parsed.data.subject, parsed.data.body);
    const announcement = await database.transaction(async (tx) => {
      const [updated] = await tx.update(dashboardAnnouncements)
        .set({ ...content, updatedAt: new Date() })
        .where(eq(dashboardAnnouncements.id, params.data.announcementId))
        .returning();
      if (!updated) {
        throw new HttpError(404, "DASHBOARD_ANNOUNCEMENT_NOT_FOUND", "Announcement not found.");
      }
      if (updated.status === "published") {
        await tx.update(inAppNotifications)
          .set({ subject: updated.subject, body: updated.body })
          .where(eq(inAppNotifications.announcementId, updated.id));
      }
      await tx.insert(adminActivity).values({
        actorUserId: admin.clerkUserId,
        action: "dashboard_announcement_updated",
        targetId: updated.id,
      });
      return updated;
    });
    res.json(UpdateAdminDashboardAnnouncementResponse.parse(announcementView(announcement)));
  });

  router.post("/admin/dashboard-announcements/:announcementId/publish", async (req, res): Promise<void> => {
    const admin = await requireAdmin(req, database);
    const params = PublishAdminDashboardAnnouncementParams.safeParse(req.params);
    if (!params.success) {
      throw new HttpError(404, "DASHBOARD_ANNOUNCEMENT_NOT_FOUND", "Announcement not found.");
    }
    const announcement = await database.transaction(async (tx) => {
      const [existing] = await tx.select().from(dashboardAnnouncements)
        .where(eq(dashboardAnnouncements.id, params.data.announcementId))
        .for("update")
        .limit(1);
      if (!existing) {
        throw new HttpError(404, "DASHBOARD_ANNOUNCEMENT_NOT_FOUND", "Announcement not found.");
      }
      if (existing.status === "published") {
        throw new HttpError(409, "DASHBOARD_ANNOUNCEMENT_ALREADY_PUBLISHED", "This announcement is already published.");
      }
      const [published] = await tx.update(dashboardAnnouncements)
        .set({ status: "published", publishedAt: new Date(), updatedAt: new Date() })
        .where(eq(dashboardAnnouncements.id, existing.id))
        .returning();
      if (!published) {
        throw new HttpError(500, "DASHBOARD_ANNOUNCEMENT_UNAVAILABLE", "The announcement could not be published.");
      }
      const recipients = await tx.select({ clerkUserId: appUsers.clerkUserId })
        .from(appUsers)
        .where(eq(appUsers.status, "active"))
        .orderBy(appUsers.createdAt);
      await createInboxCopies(tx, published, recipients.map((recipient) => recipient.clerkUserId));
      await tx.insert(adminActivity).values({
        actorUserId: admin.clerkUserId,
        action: "dashboard_announcement_published",
        targetId: published.id,
      });
      return published;
    });
    res.json(PublishAdminDashboardAnnouncementResponse.parse(announcementView(announcement)));
  });

  router.delete("/admin/dashboard-announcements/:announcementId", async (req, res): Promise<void> => {
    const admin = await requireAdmin(req, database);
    const params = DeleteAdminDashboardAnnouncementParams.safeParse(req.params);
    if (!params.success) {
      throw new HttpError(404, "DASHBOARD_ANNOUNCEMENT_NOT_FOUND", "Announcement not found.");
    }
    await database.transaction(async (tx) => {
      const [deleted] = await tx.delete(dashboardAnnouncements)
        .where(eq(dashboardAnnouncements.id, params.data.announcementId))
        .returning({ id: dashboardAnnouncements.id });
      if (!deleted) {
        throw new HttpError(404, "DASHBOARD_ANNOUNCEMENT_NOT_FOUND", "Announcement not found.");
      }
      await tx.insert(adminActivity).values({
        actorUserId: admin.clerkUserId,
        action: "dashboard_announcement_deleted",
        targetId: deleted.id,
      });
    });
    res.status(204).send(DeleteAdminDashboardAnnouncementResponse.parse(undefined));
  });

  return router;
}

export default createAdminAnnouncementsRouter();
