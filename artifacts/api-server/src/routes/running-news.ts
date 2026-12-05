import { Router, type IRouter } from "express";
import { asc, desc, eq } from "drizzle-orm";
import {
  CreateAdminRunningNewsItemBody,
  CreateAdminRunningNewsItemResponse,
  DeleteAdminRunningNewsItemParams,
  DeleteAdminRunningNewsItemResponse,
  ListAdminRunningNewsResponse,
  ListPublicRunningNewsResponse,
  UpdateAdminRunningNewsItemBody,
  UpdateAdminRunningNewsItemParams,
  UpdateAdminRunningNewsItemResponse,
  UpdateAdminRunningNewsOrderBody,
  UpdateAdminRunningNewsOrderResponse,
} from "@workspace/api-zod";
import { adminActivity, db, runningNewsItems } from "@workspace/db";
import { requireAdmin } from "../lib/authz";
import { HttpError } from "../middlewares/errors";

function newsView(item: typeof runningNewsItems.$inferSelect) {
  return {
    id: item.id,
    title: item.title,
    url: item.url,
    isActive: item.isActive,
    displayOrder: item.displayOrder,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}

function normalizedNewsInput(title: string, url: string | null, isActive: boolean) {
  const normalizedTitle = title.trim();
  if (!normalizedTitle) {
    throw new HttpError(400, "INVALID_RUNNING_NEWS_TITLE", "Enter a short title for this news item.");
  }
  if (normalizedTitle.length > 180) {
    throw new HttpError(400, "INVALID_RUNNING_NEWS_TITLE", "News titles must be 180 characters or fewer.");
  }

  let normalizedUrl: string | null = null;
  if (url !== null) {
    try {
      const parsed = new URL(url.trim());
      if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) {
        throw new Error("URL must use HTTPS and must not contain credentials.");
      }
      normalizedUrl = parsed.toString();
    } catch {
      throw new HttpError(400, "INVALID_RUNNING_NEWS_URL", "Add a valid HTTPS website URL, or leave the link empty.");
    }
  }
  return { title: normalizedTitle, url: normalizedUrl, isActive };
}

function byDisplayOrder(database: typeof db) {
  return database.select().from(runningNewsItems)
    .orderBy(asc(runningNewsItems.displayOrder), asc(runningNewsItems.createdAt), asc(runningNewsItems.id));
}

export function createRunningNewsRouter(database: typeof db = db): IRouter {
  const router: IRouter = Router();

  router.get("/site/running-news", async (_req, res): Promise<void> => {
    const items = await database.select().from(runningNewsItems)
      .where(eq(runningNewsItems.isActive, true))
      .orderBy(asc(runningNewsItems.displayOrder), asc(runningNewsItems.createdAt), asc(runningNewsItems.id));
    res.json(ListPublicRunningNewsResponse.parse({ items: items.map(newsView) }));
  });

  router.get("/admin/running-news", async (req, res): Promise<void> => {
    await requireAdmin(req, database);
    const items = await byDisplayOrder(database);
    res.json(ListAdminRunningNewsResponse.parse({ items: items.map(newsView) }));
  });

  router.post("/admin/running-news", async (req, res): Promise<void> => {
    const admin = await requireAdmin(req, database);
    const parsed = CreateAdminRunningNewsItemBody.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, "INVALID_RUNNING_NEWS_ITEM", "Review the news title, URL and active setting.");
    }
    const content = normalizedNewsInput(parsed.data.title, parsed.data.url, parsed.data.isActive);
    const [created] = await database.transaction(async (tx) => {
      const [last] = await tx.select({ displayOrder: runningNewsItems.displayOrder })
        .from(runningNewsItems)
        .orderBy(desc(runningNewsItems.displayOrder))
        .limit(1);
      const [item] = await tx.insert(runningNewsItems).values({
        ...content,
        displayOrder: (last?.displayOrder ?? -1) + 1,
        createdBy: admin.clerkUserId,
      }).returning();
      if (!item) {
        throw new HttpError(500, "RUNNING_NEWS_UNAVAILABLE", "The news item could not be saved.");
      }
      await tx.insert(adminActivity).values({
        actorUserId: admin.clerkUserId,
        action: "running_news_created",
        targetId: item.id,
      });
      return [item];
    });
    res.status(201).json(CreateAdminRunningNewsItemResponse.parse(newsView(created)));
  });

  router.put("/admin/running-news/order", async (req, res): Promise<void> => {
    const admin = await requireAdmin(req, database);
    const parsed = UpdateAdminRunningNewsOrderBody.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, "INVALID_RUNNING_NEWS_ORDER", "Submit each existing news item exactly once to set the order.");
    }

    const items = await database.transaction(async (tx) => {
      const current = await tx.select({ id: runningNewsItems.id }).from(runningNewsItems);
      const currentIds = new Set(current.map((item) => item.id));
      const orderedIds = parsed.data.orderedNewsIds;
      if (orderedIds.length !== currentIds.size || orderedIds.some((id) => !currentIds.has(id))) {
        throw new HttpError(400, "INVALID_RUNNING_NEWS_ORDER", "The order must include every existing news item exactly once.");
      }
      for (const [displayOrder, id] of orderedIds.entries()) {
        await tx.update(runningNewsItems).set({ displayOrder, updatedAt: new Date() })
          .where(eq(runningNewsItems.id, id));
      }
      await tx.insert(adminActivity).values({
        actorUserId: admin.clerkUserId,
        action: "running_news_order_updated",
        targetId: "all",
      });
      return tx.select().from(runningNewsItems)
        .orderBy(asc(runningNewsItems.displayOrder), asc(runningNewsItems.createdAt), asc(runningNewsItems.id));
    });
    res.json(UpdateAdminRunningNewsOrderResponse.parse({ items: items.map(newsView) }));
  });

  router.put("/admin/running-news/:newsId", async (req, res): Promise<void> => {
    const admin = await requireAdmin(req, database);
    const params = UpdateAdminRunningNewsItemParams.safeParse(req.params);
    const parsed = UpdateAdminRunningNewsItemBody.safeParse(req.body);
    if (!params.success) {
      throw new HttpError(404, "RUNNING_NEWS_NOT_FOUND", "Running news item not found.");
    }
    if (!parsed.success) {
      throw new HttpError(400, "INVALID_RUNNING_NEWS_ITEM", "Review the news title, URL and active setting.");
    }
    const content = normalizedNewsInput(parsed.data.title, parsed.data.url, parsed.data.isActive);
    const item = await database.transaction(async (tx) => {
      const [updated] = await tx.update(runningNewsItems)
        .set({ ...content, updatedAt: new Date() })
        .where(eq(runningNewsItems.id, params.data.newsId))
        .returning();
      if (!updated) {
        throw new HttpError(404, "RUNNING_NEWS_NOT_FOUND", "Running news item not found.");
      }
      await tx.insert(adminActivity).values({
        actorUserId: admin.clerkUserId,
        action: "running_news_updated",
        targetId: updated.id,
      });
      return updated;
    });
    res.json(UpdateAdminRunningNewsItemResponse.parse(newsView(item)));
  });

  router.delete("/admin/running-news/:newsId", async (req, res): Promise<void> => {
    const admin = await requireAdmin(req, database);
    const params = DeleteAdminRunningNewsItemParams.safeParse(req.params);
    if (!params.success) {
      throw new HttpError(404, "RUNNING_NEWS_NOT_FOUND", "Running news item not found.");
    }
    await database.transaction(async (tx) => {
      const [deleted] = await tx.delete(runningNewsItems)
        .where(eq(runningNewsItems.id, params.data.newsId))
        .returning({ id: runningNewsItems.id });
      if (!deleted) {
        throw new HttpError(404, "RUNNING_NEWS_NOT_FOUND", "Running news item not found.");
      }
      await tx.insert(adminActivity).values({
        actorUserId: admin.clerkUserId,
        action: "running_news_deleted",
        targetId: deleted.id,
      });
    });
    res.status(204).send(DeleteAdminRunningNewsItemResponse.parse(undefined));
  });

  return router;
}

export default createRunningNewsRouter();
