import { Router, type Request, type IRouter } from "express";
import { and, asc, count, desc, eq, ilike, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { z } from "zod/v4";
import * as contract from "@workspace/api-zod";
import { browserPushDeliveries as deliveries, browserPushMedia as media, browserPushNotifications as notifications, browserPushSubscriptions as subscriptions, db } from "@workspace/db";
import { requireAdmin } from "../lib/authz";
import { getRequestAuth } from "../lib/session-auth";
import { HttpError } from "../middlewares/errors";
import {
  archivePushNotification,
  cancelPushNotification,
  createPushCategory,
  deletePushCategory,
  deletePushNotification,
  duplicatePushNotification,
  estimatePushAudience,
  initializePushKeys,
  listPushCategories,
  pushAnalytics,
  pushAssetScope,
  pushNotificationDto,
  pushSettingsDto,
  readPushActivationHistory,
  readPushSettings,
  requirePushNotification,
  restorePushNotification,
  savePushNotification,
  savePushSettings,
  sendPushNotification,
  testPushConfiguration,
  updatePushCategory,
  type PushAudienceType,
  type PushDatabase,
} from "../lib/browser-push-service";
import { equalPushProof, newPushCapability, pushHash, pushReceiptToken, sealPushSecret, validatePushSubscription } from "../lib/browser-push-security";
import { createProjectAssetReadUrl, createProjectAssetUpload } from "../lib/project-asset-storage";
import { confirmPushImage } from "../lib/browser-push-storage";

const counters = new Map<string, { until: number; count: number }>();
function guardRateLimit(key: string, limit = 120) {
  const now = Date.now(), current = counters.get(key);
  if (!current || current.until <= now) counters.set(key, { until: now + 60_000, count: 1 });
  else if (++current.count > limit) throw new HttpError(429, "PUSH_RATE_LIMIT", "Too many notification requests. Wait one minute and retry.");
  if (counters.size > 10_000) for (const [k, value] of counters) { if (value.until <= now || counters.size > 10_000) counters.delete(k); }
}
function guardPublicMutation(req: Request, limit = 120) {
  if (req.get("sec-fetch-site") === "cross-site") throw new HttpError(403, "PUSH_ORIGIN_FORBIDDEN", "Manage notifications from the Airdrop Launchpad website.");
  guardRateLimit(`${String(req.route?.path ?? req.path)}:${pushHash(req.ip ?? "unknown")}`, limit);
}
function valid<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new HttpError(400, "INVALID_PUSH_REQUEST", "Check the notification fields, date, image metadata and device details, then retry.");
  return parsed.data;
}
function pathId(req: Request, field: string) {
  return valid(z.uuid(), req.params[field]);
}
async function managedSubscription(database: PushDatabase, id: string, token: string) {
  const [row] = await database.select().from(subscriptions).where(eq(subscriptions.id, id)).limit(1);
  if (!row || !equalPushProof(row.managementHash, pushHash(token))) throw new HttpError(403, "PUSH_DEVICE_ACCESS_DENIED", "This browser cannot manage that subscription. Re-enable notifications on this device.");
  return row;
}
type PushMediaRow = typeof media.$inferSelect;
export type BrowserPushStorage = {
  upload: typeof createProjectAssetUpload;
  read: typeof createProjectAssetReadUrl;
  confirm: typeof confirmPushImage;
  download: (image: PushMediaRow) => Promise<Buffer>;
};
const defaultStorage: BrowserPushStorage = {
  upload: createProjectAssetUpload, read: createProjectAssetReadUrl, confirm: confirmPushImage,
  async download(image) {
    const response = await fetch(await createProjectAssetReadUrl(image.objectPath, pushAssetScope(image.notificationId)), { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new HttpError(503, "PUSH_IMAGE_UNAVAILABLE", "The notification image could not be loaded.");
    return Buffer.from(await response.arrayBuffer());
  },
};

export function createBrowserPushRouter(database: PushDatabase = db, storage: BrowserPushStorage = defaultStorage): IRouter {
  const router = Router();
  router.use("/admin/browser-push", async (req, res, next) => {
    res.locals.pushAdmin = await requireAdmin(req, database); next();
  });
  router.use(["/browser-push", "/admin/browser-push"], (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });

  // Public config never exposes internal Admin setup or configuration messages.
  router.get("/browser-push/config", async (_req, res) => {
    const settings = pushSettingsDto(await readPushSettings(database));
    const active = settings.enabled && settings.configured;
    res.json(contract.GetBrowserPushConfigResponse.parse({
      enabled: active,
      configured: settings.configured,
      publicKey: active ? settings.publicKey : null,
      reason: null,
    }));
  });

  router.post("/browser-push/subscriptions", async (req, res) => {
    guardPublicMutation(req, 15);
    const body = valid(contract.RegisterBrowserPushSubscriptionBody, req.body);
    const config = pushSettingsDto(await readPushSettings(database));
    if (!config.enabled || !config.configured) throw new HttpError(409, "PUSH_DISABLED", "Browser notifications are currently unavailable.");
    const subscription = validatePushSubscription(body.subscription);
    const endpointHash = pushHash(subscription.endpoint), identityHash = pushHash(`${subscription.endpoint}\0${subscription.keys.auth}\0${subscription.keys.p256dh}`);
    const managementToken = newPushCapability();
    const authUserId = getRequestAuth(req).userId ?? null;
    const saved = await database.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('browser-push-subscription-registry'))`);
      if (body.previousSubscriptionId) {
        const [previous] = await tx.select().from(subscriptions).where(eq(subscriptions.id, body.previousSubscriptionId)).limit(1);
        if (!previous || !body.managementToken || !equalPushProof(previous.managementHash, pushHash(body.managementToken))) throw new HttpError(403, "PUSH_DEVICE_ACCESS_DENIED", "This browser cannot replace that subscription.");
      }
      const [existing] = await tx.select().from(subscriptions).where(eq(subscriptions.endpointHash, endpointHash)).limit(1);
      if (existing && !equalPushProof(existing.identityHash, identityHash)) throw new HttpError(403, "PUSH_DEVICE_ACCESS_DENIED", "The supplied browser keys do not match this subscription.");
      if (body.previousSubscriptionId && body.previousSubscriptionId !== existing?.id) await tx.update(subscriptions).set({ active: false, disabledReason: "Replaced by this browser", updatedAt: new Date() }).where(eq(subscriptions.id, body.previousSubscriptionId));
      const userId = authUserId ?? existing?.userId ?? null;
      const value = { userId, identityHash, subscriptionCipher: sealPushSecret(JSON.stringify(subscription)), managementHash: pushHash(managementToken), active: true, disabledReason: null, updatedAt: new Date() };
      const [row] = await tx.insert(subscriptions).values({ endpointHash, ...value }).onConflictDoUpdate({ target: subscriptions.endpointHash, set: value }).returning();
      return row;
    });
    res.json(contract.RegisterBrowserPushSubscriptionResponse.parse({ id: saved.id, active: saved.active, disabledReason: saved.disabledReason, managementToken }));
  });

  router.post("/browser-push/subscriptions/:subscriptionId/status", async (req, res) => {
    guardPublicMutation(req);
    const body = valid(contract.GetBrowserPushSubscriptionStatusBody, req.body);
    const row = await managedSubscription(database, pathId(req, "subscriptionId"), body.managementToken);
    res.json(contract.GetBrowserPushSubscriptionStatusResponse.parse({ id: row.id, active: row.active, disabledReason: row.disabledReason }));
  });

  router.put("/browser-push/subscriptions/:subscriptionId", async (req, res) => {
    guardPublicMutation(req);
    const body = valid(contract.UpdateBrowserPushSubscriptionBody, req.body), id = pathId(req, "subscriptionId");
    await managedSubscription(database, id, body.managementToken);
    if (body.active) throw new HttpError(409, "PUSH_RECONNECTION_REQUIRED", "Use Enable Notifications on this browser to reconnect and verify its current subscription.");
    const [row] = await database.update(subscriptions).set({ active: body.active, disabledReason: body.active ? null : "Disabled by this browser", updatedAt: new Date() }).where(eq(subscriptions.id, id)).returning();
    res.json(contract.UpdateBrowserPushSubscriptionResponse.parse({ id, active: row.active, disabledReason: row.disabledReason }));
  });

  router.post("/browser-push/receipts", async (req, res) => {
    guardPublicMutation(req, 180);
    const body = valid(contract.RecordBrowserPushReceiptBody, req.body);
    if (!equalPushProof(body.token, pushReceiptToken(body.deliveryId))) throw new HttpError(403, "INVALID_PUSH_RECEIPT", "This receipt is not authorized.");
    const [row] = await database.select().from(deliveries).where(eq(deliveries.id, body.deliveryId)).limit(1);
    if (!row || !row.attemptedAt || Date.now() - row.expiresAt.getTime() > 30 * 86400_000) throw new HttpError(410, "PUSH_RECEIPT_EXPIRED", "This notification receipt is unavailable or expired.");
    const field = body.type === "clicked" ? deliveries.clickedAt : deliveries.displayRequestedAt;
    await database.update(deliveries).set(body.type === "clicked" ? { clickedAt: new Date() } : { displayRequestedAt: new Date() }).where(and(eq(deliveries.id, row.id), isNull(field)));
    res.json({ ok: true });
  });

  router.get("/browser-push/media/:mediaId", async (req, res) => {
    const [image] = await database.select().from(media).where(and(eq(media.id, pathId(req, "mediaId")), isNotNull(media.confirmedAt))).limit(1);
    if (!image) throw new HttpError(404, "PUSH_IMAGE_NOT_FOUND", "Notification image not found.");
    const [attempt] = await database.select({ id: deliveries.id }).from(deliveries).where(and(eq(deliveries.notificationId, image.notificationId), inArray(deliveries.status, ["attempting", "accepted", "unknown"]))).limit(1);
    if (!attempt) throw new HttpError(404, "PUSH_IMAGE_NOT_FOUND", "Notification image is not public.");
    res.type("image/webp").setHeader("X-Content-Type-Options", "nosniff");
    res.send(await storage.download(image));
  });

  router.get("/admin/browser-push/settings", async (_req, res) => {
    const [row, history] = await Promise.all([readPushSettings(database), readPushActivationHistory(database)]);
    res.json(contract.GetAdminBrowserPushSettingsResponse.parse(pushSettingsDto(row, history)));
  });

  router.post("/admin/browser-push/initialize", async (_req, res) => {
    const row = await initializePushKeys(res.locals.pushAdmin.clerkUserId, database);
    const history = await readPushActivationHistory(database);
    res.json(contract.InitializeAdminBrowserPushResponse.parse(pushSettingsDto(row, history)));
  });

  router.put("/admin/browser-push/settings", async (req, res) => {
    const body = valid(contract.UpdateAdminBrowserPushSettingsBody, req.body);
    const row = await savePushSettings(res.locals.pushAdmin.clerkUserId, body, database);
    const history = await readPushActivationHistory(database);
    res.json(contract.UpdateAdminBrowserPushSettingsResponse.parse(pushSettingsDto(row, history)));
  });

  router.post("/admin/browser-push/test", async (_req, res) => {
    guardRateLimit(`admin-push-test:${res.locals.pushAdmin.clerkUserId}`, 15);
    res.json(contract.TestAdminBrowserPushConfigurationResponse.parse(await testPushConfiguration(res.locals.pushAdmin.clerkUserId, database)));
  });

  router.get("/admin/browser-push/audience-estimate", async (req, res) => {
    const query = valid(contract.GetAdminBrowserPushAudienceEstimateQueryParams, req.query);
    res.json(contract.GetAdminBrowserPushAudienceEstimateResponse.parse(await estimatePushAudience((query.audienceType as PushAudienceType) ?? "all_subscribed", database)));
  });

  router.get("/admin/browser-push/categories", async (_req, res) => {
    res.json(contract.ListAdminBrowserPushCategoriesResponse.parse({ items: await listPushCategories(database) }));
  });

  router.post("/admin/browser-push/categories", async (req, res) => {
    const body = valid(contract.CreateAdminBrowserPushCategoryBody, req.body);
    res.status(201).json(contract.CreateAdminBrowserPushCategoryResponse.parse(await createPushCategory(res.locals.pushAdmin.clerkUserId, body, database)));
  });

  router.put("/admin/browser-push/categories/:categoryId", async (req, res) => {
    const body = valid(contract.UpdateAdminBrowserPushCategoryBody, req.body);
    res.json(contract.UpdateAdminBrowserPushCategoryResponse.parse(await updatePushCategory(res.locals.pushAdmin.clerkUserId, pathId(req, "categoryId"), body, database)));
  });

  router.delete("/admin/browser-push/categories/:categoryId", async (req, res) => {
    await deletePushCategory(res.locals.pushAdmin.clerkUserId, pathId(req, "categoryId"), database);
    res.json({ ok: true });
  });

  router.get("/admin/browser-push/analytics", async (_req, res) => {
    res.json(contract.GetAdminBrowserPushAnalyticsResponse.parse(await pushAnalytics(database)));
  });

  router.get("/admin/browser-push/notifications", async (req, res) => {
    const query = valid(contract.ListAdminBrowserPushNotificationsQueryParams, req.query), page = query.page ?? 1;
    const search = query.search?.trim();
    const statusClause = query.status === "archived"
      ? isNotNull(notifications.archivedAt)
      : query.status === "history"
        ? and(isNull(notifications.archivedAt), inArray(notifications.status, ["sent", "partial", "failed", "cancelled"]))
        : query.status
          ? and(isNull(notifications.archivedAt), eq(notifications.status, query.status))
          : isNull(notifications.archivedAt);
    const where = and(
      isNull(notifications.deletedAt),
      statusClause,
      query.categoryId ? eq(notifications.categoryId, query.categoryId) : undefined,
      search ? or(ilike(notifications.title, `%${search}%`), ilike(notifications.message, `%${search}%`)) : undefined,
    );
    const orderBy = query.sort === "oldest"
      ? asc(notifications.createdAt)
      : query.sort === "scheduled"
        ? asc(notifications.scheduledAt)
        : query.sort === "title"
          ? asc(notifications.title)
          : desc(notifications.createdAt);
    const [rows, [total]] = await Promise.all([
      database.select().from(notifications).where(where).orderBy(orderBy).limit(20).offset((page - 1) * 20),
      database.select({ value: count() }).from(notifications).where(where),
    ]);
    res.json(contract.ListAdminBrowserPushNotificationsResponse.parse({ items: await Promise.all(rows.map((r) => pushNotificationDto(r, database))), total: total.value, page, pageSize: 20 }));
  });

  router.post("/admin/browser-push/notifications", async (req, res) => {
    const body = valid(contract.CreateAdminBrowserPushNotificationBody, req.body);
    res.status(201).json(contract.CreateAdminBrowserPushNotificationResponse.parse(await pushNotificationDto(await savePushNotification(res.locals.pushAdmin.clerkUserId, body, database), database)));
  });

  router.get("/admin/browser-push/notifications/:notificationId", async (req, res) => {
    res.json(contract.GetAdminBrowserPushNotificationResponse.parse(await pushNotificationDto(await requirePushNotification(database, pathId(req, "notificationId")), database, true, storage.read)));
  });

  router.put("/admin/browser-push/notifications/:notificationId", async (req, res) => {
    const body = valid(contract.UpdateAdminBrowserPushNotificationBody, req.body);
    res.json(contract.UpdateAdminBrowserPushNotificationResponse.parse(await pushNotificationDto(await savePushNotification(res.locals.pushAdmin.clerkUserId, body, database, pathId(req, "notificationId"), body.expectedVersion), database, true, storage.read)));
  });

  router.delete("/admin/browser-push/notifications/:notificationId", async (req, res) => {
    const body = valid(contract.DeleteAdminBrowserPushNotificationBody, req.body);
    await deletePushNotification(res.locals.pushAdmin.clerkUserId, pathId(req, "notificationId"), body.expectedVersion, database);
    res.json({ ok: true });
  });

  router.post("/admin/browser-push/notifications/:notificationId/send", async (req, res) => {
    guardRateLimit(`admin-push-send:${res.locals.pushAdmin.clerkUserId}`, 20);
    const body = valid(contract.SendAdminBrowserPushNotificationBody, req.body);
    res.status(202).json(contract.SendAdminBrowserPushNotificationResponse.parse(await pushNotificationDto(await sendPushNotification(res.locals.pushAdmin.clerkUserId, pathId(req, "notificationId"), body.expectedVersion, database), database)));
  });

  router.post("/admin/browser-push/notifications/:notificationId/duplicate", async (req, res) => {
    res.status(201).json(contract.DuplicateAdminBrowserPushNotificationResponse.parse(await pushNotificationDto(await duplicatePushNotification(res.locals.pushAdmin.clerkUserId, pathId(req, "notificationId"), database), database)));
  });

  router.post("/admin/browser-push/notifications/:notificationId/cancel", async (req, res) => {
    const body = valid(contract.CancelAdminBrowserPushNotificationBody, req.body);
    res.json(contract.CancelAdminBrowserPushNotificationResponse.parse(await pushNotificationDto(await cancelPushNotification(res.locals.pushAdmin.clerkUserId, pathId(req, "notificationId"), body.expectedVersion, database), database)));
  });

  router.post("/admin/browser-push/notifications/:notificationId/archive", async (req, res) => {
    const body = valid(contract.ArchiveAdminBrowserPushNotificationBody, req.body);
    res.json(contract.ArchiveAdminBrowserPushNotificationResponse.parse(await pushNotificationDto(await archivePushNotification(res.locals.pushAdmin.clerkUserId, pathId(req, "notificationId"), body.expectedVersion, database), database)));
  });

  router.post("/admin/browser-push/notifications/:notificationId/restore", async (req, res) => {
    const body = valid(contract.RestoreAdminBrowserPushNotificationBody, req.body);
    res.json(contract.RestoreAdminBrowserPushNotificationResponse.parse(await pushNotificationDto(await restorePushNotification(res.locals.pushAdmin.clerkUserId, pathId(req, "notificationId"), body.expectedVersion, database), database)));
  });

  router.get("/admin/browser-push/notifications/:notificationId/deliveries", async (req, res) => {
    const id = pathId(req, "notificationId"), query = valid(contract.ListAdminBrowserPushDeliveriesQueryParams, req.query), page = query.page ?? 1;
    const [rows, [total]] = await Promise.all([
      database.select().from(deliveries).where(eq(deliveries.notificationId, id)).orderBy(desc(deliveries.createdAt)).limit(50).offset((page - 1) * 50),
      database.select({ value: count() }).from(deliveries).where(eq(deliveries.notificationId, id)),
    ]);
    res.json(contract.ListAdminBrowserPushDeliveriesResponse.parse({ items: rows, total: total.value, page, pageSize: 50 }));
  });

  router.post("/admin/browser-push/notifications/:notificationId/media", async (req, res) => {
    valid(contract.RequestAdminBrowserPushMediaUploadBody, req.body);
    const id = pathId(req, "notificationId"), notification = await requirePushNotification(database, id);
    if (!["draft", "scheduled"].includes(notification.status) || notification.archivedAt) throw new HttpError(409, "PUSH_EDIT_CONFLICT", "Images cannot be attached after delivery begins.");
    const upload = await storage.upload(pushAssetScope(id));
    const [image] = await database.insert(media).values({ notificationId: id, objectPath: upload.objectPath }).returning();
    res.json(contract.RequestAdminBrowserPushMediaUploadResponse.parse({ mediaId: image.id, uploadURL: upload.uploadURL }));
  });

  router.post("/admin/browser-push/media/:mediaId/confirm", async (req, res) => {
    const [current] = await database.select().from(media).where(eq(media.id, pathId(req, "mediaId"))).limit(1);
    if (!current) throw new HttpError(404, "PUSH_IMAGE_NOT_FOUND", "This upload was not found.");
    const notification = await requirePushNotification(database, current.notificationId);
    if (!["draft", "scheduled"].includes(notification.status) || notification.archivedAt) throw new HttpError(409, "PUSH_EDIT_CONFLICT", "This notification has entered delivery.");
    let image = current;
    if (!image.confirmedAt) {
      const confirmed = await storage.confirm(current);
      [image] = await database.update(media).set(confirmed).where(and(eq(media.id, current.id), isNull(media.confirmedAt))).returning();
      if (!image) [image] = await database.select().from(media).where(eq(media.id, current.id));
    }
    res.json(contract.ConfirmAdminBrowserPushMediaUploadResponse.parse({
      id: image.id, publicUrl: `/api/browser-push/media/${image.id}`, previewUrl: await storage.read(image.objectPath, pushAssetScope(image.notificationId)),
      contentType: image.contentType, size: image.size, width: image.width, height: image.height,
    }));
  });

  return router;
}
export default createBrowserPushRouter();
