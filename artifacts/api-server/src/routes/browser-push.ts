import { Router, type Request, type IRouter } from "express";
import { and, count, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod/v4";
import * as contract from "@workspace/api-zod";
import { browserPushDeliveries as deliveries, browserPushMedia as media, browserPushNotifications as notifications, browserPushSubscriptions as subscriptions, db } from "@workspace/db";
import { requireAdmin } from "../lib/authz";
import { HttpError } from "../middlewares/errors";
import { deletePushNotification, initializePushKeys, pushAnalytics, pushAssetScope, pushNotificationDto, pushSettingsDto, readPushSettings, requirePushNotification, savePushNotification, savePushSettings, sendPushNotification, type PushDatabase } from "../lib/browser-push-service";
import { equalPushProof, newPushCapability, pushHash, pushReceiptToken, sealPushSecret, validatePushSubscription } from "../lib/browser-push-security";
import { createProjectAssetReadUrl, createProjectAssetUpload } from "../lib/project-asset-storage";
import { confirmPushImage } from "../lib/browser-push-storage";

const counters = new Map<string, { until: number; count: number }>();
function guardPublicMutation(req: Request, limit = 120) {
  if (req.get("sec-fetch-site") === "cross-site") throw new HttpError(403, "PUSH_ORIGIN_FORBIDDEN", "Manage notifications from the Airdrop Launchpad website.");
  const key = `${String(req.route?.path ?? req.path)}:${pushHash(req.ip ?? "unknown")}`;
  const now = Date.now(), current = counters.get(key);
  if (!current || current.until <= now) counters.set(key, { until: now + 60_000, count: 1 });
  else if (++current.count > limit) throw new HttpError(429, "PUSH_RATE_LIMIT", "Too many notification requests. Wait one minute and retry.");
  if (counters.size > 10_000) for (const [k, value] of counters) { if (value.until <= now || counters.size > 10_000) counters.delete(k); }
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
  router.get("/browser-push/config", async (_req, res) => {
    const settings = pushSettingsDto(await readPushSettings(database));
    res.json(contract.GetBrowserPushConfigResponse.parse({
      enabled: settings.enabled && settings.configured, configured: settings.configured,
      publicKey: settings.configured ? settings.publicKey : null,
      reason: !settings.configured ? "Browser push has not been initialized by Admin." : !settings.enabled ? "Browser notifications are currently paused by Admin." : null,
    }));
  });
  router.post("/browser-push/subscriptions", async (req, res) => {
    guardPublicMutation(req, 15);
    const body = valid(contract.RegisterBrowserPushSubscriptionBody, req.body);
    const config = pushSettingsDto(await readPushSettings(database));
    if (!config.enabled || !config.configured) throw new HttpError(409, "PUSH_DISABLED", "Browser notifications have not been enabled by Admin.");
    const subscription = validatePushSubscription(body.subscription);
    const endpointHash = pushHash(subscription.endpoint), identityHash = pushHash(`${subscription.endpoint}\0${subscription.keys.auth}\0${subscription.keys.p256dh}`);
    const managementToken = newPushCapability();
    const saved = await database.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('browser-push-subscription-registry'))`);
      if (body.previousSubscriptionId) {
        const [previous] = await tx.select().from(subscriptions).where(eq(subscriptions.id, body.previousSubscriptionId)).limit(1);
        if (!previous || !body.managementToken || !equalPushProof(previous.managementHash, pushHash(body.managementToken))) throw new HttpError(403, "PUSH_DEVICE_ACCESS_DENIED", "This browser cannot replace that subscription.");
      }
      const [existing] = await tx.select().from(subscriptions).where(eq(subscriptions.endpointHash, endpointHash)).limit(1);
      if (existing && !equalPushProof(existing.identityHash, identityHash)) throw new HttpError(403, "PUSH_DEVICE_ACCESS_DENIED", "The supplied browser keys do not match this subscription.");
      if (body.previousSubscriptionId && body.previousSubscriptionId !== existing?.id) await tx.update(subscriptions).set({ active: false, disabledReason: "Replaced by this browser", updatedAt: new Date() }).where(eq(subscriptions.id, body.previousSubscriptionId));
      const value = { identityHash, subscriptionCipher: sealPushSecret(JSON.stringify(subscription)), managementHash: pushHash(managementToken), active: true, disabledReason: null, updatedAt: new Date() };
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
  router.get("/admin/browser-push/settings", async (_req, res) => { res.json(contract.GetAdminBrowserPushSettingsResponse.parse(pushSettingsDto(await readPushSettings(database)))); });
  router.post("/admin/browser-push/initialize", async (_req, res) => { res.json(contract.InitializeAdminBrowserPushResponse.parse(pushSettingsDto(await initializePushKeys(res.locals.pushAdmin.clerkUserId, database)))); });
  router.put("/admin/browser-push/settings", async (req, res) => {
    const body = valid(contract.UpdateAdminBrowserPushSettingsBody, req.body);
    res.json(contract.UpdateAdminBrowserPushSettingsResponse.parse(pushSettingsDto(await savePushSettings(res.locals.pushAdmin.clerkUserId, body, database))));
  });
  router.get("/admin/browser-push/analytics", async (_req, res) => { res.json(contract.GetAdminBrowserPushAnalyticsResponse.parse(await pushAnalytics(database))); });
  router.get("/admin/browser-push/notifications", async (req, res) => {
    const query = valid(contract.ListAdminBrowserPushNotificationsQueryParams, req.query), page = query.page ?? 1;
    const where = and(isNull(notifications.deletedAt), query.status ? eq(notifications.status, query.status) : undefined);
    const [rows, [total]] = await Promise.all([
      database.select().from(notifications).where(where).orderBy(desc(notifications.createdAt)).limit(20).offset((page - 1) * 20),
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
    await deletePushNotification(res.locals.pushAdmin.clerkUserId, pathId(req, "notificationId"), body.expectedVersion, database); res.json({ ok: true });
  });
  router.post("/admin/browser-push/notifications/:notificationId/send", async (req, res) => {
    const body = valid(contract.SendAdminBrowserPushNotificationBody, req.body);
    res.status(202).json(contract.SendAdminBrowserPushNotificationResponse.parse(await pushNotificationDto(await sendPushNotification(res.locals.pushAdmin.clerkUserId, pathId(req, "notificationId"), body.expectedVersion, database), database)));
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
    if (!["draft", "scheduled"].includes(notification.status)) throw new HttpError(409, "PUSH_EDIT_CONFLICT", "Images cannot be attached after delivery begins.");
    const upload = await storage.upload(pushAssetScope(id));
    const [image] = await database.insert(media).values({ notificationId: id, objectPath: upload.objectPath }).returning();
    res.json(contract.RequestAdminBrowserPushMediaUploadResponse.parse({ mediaId: image.id, uploadURL: upload.uploadURL }));
  });
  router.post("/admin/browser-push/media/:mediaId/confirm", async (req, res) => {
    const [current] = await database.select().from(media).where(eq(media.id, pathId(req, "mediaId"))).limit(1);
    if (!current) throw new HttpError(404, "PUSH_IMAGE_NOT_FOUND", "This upload was not found.");
    const notification = await requirePushNotification(database, current.notificationId);
    if (!["draft", "scheduled"].includes(notification.status)) throw new HttpError(409, "PUSH_EDIT_CONFLICT", "This notification has entered delivery.");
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
