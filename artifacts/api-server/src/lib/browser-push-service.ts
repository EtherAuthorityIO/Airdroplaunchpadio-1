import { and, count, desc, eq, isNull, sql } from "drizzle-orm";
import * as webpush from "web-push";
import { adminActivity, browserPushDeliveries as deliveries, browserPushMedia as media, browserPushNotifications as notifications, browserPushSettings as settings, browserPushSubscriptions as subscriptions, db } from "@workspace/db";
import { HttpError } from "../middlewares/errors";
import { openPushSecret, sealPushSecret, validatePushDestination, validatePushSubject } from "./browser-push-security";
import { createProjectAssetReadUrl } from "./project-asset-storage";

export type PushDatabase = typeof db;
export type PushTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type PushNotification = typeof notifications.$inferSelect;
export type PushWrite = { title: string; message: string; destinationUrl: string | null; mediaId: string | null; mediaKind: string; status: string; scheduledAt: Date | null };
export const pushAssetScope = (id: string) => `push-${id}`;
export async function readPushSettings(database: PushDatabase = db) {
  const [row] = await database.select().from(settings).where(eq(settings.id, "primary")).limit(1);
  return row;
}
export function pushSettingsDto(row?: typeof settings.$inferSelect) {
  let configured = false;
  if (row?.publicKey && row.privateKeyCipher) {
    try { configured = Boolean(openPushSecret(row.privateKeyCipher)); } catch { configured = false; }
  }
  return { enabled: row?.enabled ?? false, configured, publicKey: row?.publicKey ?? null, contactSubject: row?.contactSubject ?? "mailto:contact@airdroplaunchpad.com", ttlSeconds: row?.ttlSeconds ?? 86400 };
}
export async function initializePushKeys(actorId: string, database: PushDatabase = db) {
  return database.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('browser-push-key-initialization'))`);
    const [existing] = await tx.select().from(settings).where(eq(settings.id, "primary")).limit(1);
    if (existing?.privateKeyCipher && existing.publicKey) { openPushSecret(existing.privateKeyCipher); return existing; }
    const keys = webpush.generateVAPIDKeys();
    const [row] = await tx.insert(settings).values({
      id: "primary", publicKey: keys.publicKey, privateKeyCipher: sealPushSecret(keys.privateKey), updatedBy: actorId,
    }).onConflictDoUpdate({ target: settings.id, set: { publicKey: keys.publicKey, privateKeyCipher: sealPushSecret(keys.privateKey), updatedBy: actorId, updatedAt: new Date() } }).returning();
    await tx.insert(adminActivity).values({ actorUserId: actorId, action: "browser_push_initialized", targetId: "primary" });
    return row;
  });
}
export async function savePushSettings(actorId: string, input: { enabled: boolean; contactSubject: string; ttlSeconds: number }, database: PushDatabase = db) {
  const contactSubject = validatePushSubject(input.contactSubject.trim());
  return database.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('browser-push-key-initialization'))`);
    const [current] = await tx.select().from(settings).where(eq(settings.id, "primary")).limit(1);
    if (input.enabled && !pushSettingsDto(current).configured) throw new HttpError(409, "PUSH_INITIALIZATION_REQUIRED", "Initialize secure push keys before enabling browser notifications.");
    const value = { ...input, contactSubject, updatedBy: actorId, updatedAt: new Date() };
    const [row] = await tx.insert(settings).values({ id: "primary", ...value }).onConflictDoUpdate({ target: settings.id, set: value }).returning();
    await tx.insert(adminActivity).values({ actorUserId: actorId, action: "browser_push_settings_updated", targetId: "primary" });
    return row;
  });
}
export async function pushCounts(database: PushDatabase | PushTransaction, notificationId?: string) {
  const [r] = await database.select({
    recipients: count(),
    pending: sql<number>`count(*) FILTER (WHERE ${deliveries.status} = 'pending')::int`,
    attempting: sql<number>`count(*) FILTER (WHERE ${deliveries.status} = 'attempting')::int`,
    accepted: sql<number>`count(*) FILTER (WHERE ${deliveries.status} = 'accepted')::int`,
    failed: sql<number>`count(*) FILTER (WHERE ${deliveries.status} = 'failed')::int`,
    unknown: sql<number>`count(*) FILTER (WHERE ${deliveries.status} = 'unknown')::int`,
    skipped: sql<number>`count(*) FILTER (WHERE ${deliveries.status} = 'skipped')::int`,
    displayRequests: sql<number>`count(*) FILTER (WHERE ${deliveries.displayRequestedAt} IS NOT NULL)::int`,
    clicks: sql<number>`count(*) FILTER (WHERE ${deliveries.clickedAt} IS NOT NULL)::int`,
  }).from(deliveries).where(notificationId ? eq(deliveries.notificationId, notificationId) : undefined);
  return r!;
}
export async function pushNotificationDto(row: PushNotification, database: PushDatabase = db, preview = false, readAsset = createProjectAssetReadUrl) {
  let mediaPreviewUrl: string | null = null;
  if (preview && row.mediaId) {
    const [image] = await database.select().from(media).where(eq(media.id, row.mediaId)).limit(1);
    if (image?.confirmedAt) mediaPreviewUrl = await readAsset(image.objectPath, pushAssetScope(row.id));
  }
  return {
    id: row.id, version: row.version, title: row.title, message: row.message, destinationUrl: row.destinationUrl,
    mediaId: row.mediaId, mediaKind: row.mediaKind, mediaPreviewUrl, status: row.status, scheduledAt: row.scheduledAt,
    queuedAt: row.queuedAt, finishedAt: row.finishedAt, failureCode: row.failureCode, createdAt: row.createdAt,
    updatedAt: row.updatedAt, counts: await pushCounts(database, row.id),
  };
}
export async function requirePushNotification(database: PushDatabase | PushTransaction, id: string, lock = false) {
  const query = database.select().from(notifications).where(and(eq(notifications.id, id), isNull(notifications.deletedAt))).limit(1);
  const [row] = lock ? await query.for("update") : await query;
  if (!row) throw new HttpError(404, "PUSH_NOTIFICATION_NOT_FOUND", "This notification is not available.");
  return row;
}
export function validatePushWrite(input: PushWrite) {
  const title = input.title.trim(), message = input.message.trim(), destinationUrl = validatePushDestination(input.destinationUrl);
  if (!title || !message) throw new HttpError(400, "PUSH_CONTENT_REQUIRED", "Enter a notification title and message.");
  if (Buffer.byteLength(title + message + (destinationUrl ?? ""), "utf8") > 2500) throw new HttpError(400, "PUSH_CONTENT_TOO_LARGE", "This notification exceeds the secure push payload limit. Shorten its text or destination URL.");
  if (input.status === "scheduled" && (!input.scheduledAt || input.scheduledAt.getTime() <= Date.now())) throw new HttpError(400, "PUSH_SCHEDULE_IN_PAST", "Choose a future date and time for scheduled notifications.");
  return { ...input, title, message, destinationUrl, scheduledAt: input.status === "scheduled" ? input.scheduledAt : null };
}
export async function savePushNotification(actorId: string, input: PushWrite, database: PushDatabase = db, id?: string, expectedVersion?: number) {
  const values = validatePushWrite(input);
  return database.transaction(async (tx) => {
    const current = id ? await requirePushNotification(tx, id, true) : null;
    if (current && (current.version !== expectedVersion || !["draft", "scheduled"].includes(current.status))) throw new HttpError(409, "PUSH_EDIT_CONFLICT", "This notification changed or has already entered delivery. Refresh it; sent content cannot be edited.");
    if (values.mediaId) {
      const [image] = await tx.select().from(media).where(eq(media.id, values.mediaId)).limit(1);
      if (!image?.confirmedAt || image.notificationId !== id) throw new HttpError(400, "PUSH_MEDIA_NOT_READY", "Choose a confirmed image uploaded for this notification.");
    }
    const [row] = current ? await tx.update(notifications).set({ ...values, version: current.version + 1, updatedAt: new Date() }).where(eq(notifications.id, current.id)).returning()
      : await tx.insert(notifications).values({ ...values, createdBy: actorId }).returning();
    await tx.insert(adminActivity).values({ actorUserId: actorId, action: current ? "browser_push_updated" : "browser_push_created", targetId: row.id });
    return row;
  });
}
export async function enqueuePushNotification(tx: PushTransaction, row: PushNotification, ttl: number) {
  const active = await tx.select({ id: subscriptions.id }).from(subscriptions).where(eq(subscriptions.active, true));
  if (!active.length) throw new HttpError(409, "PUSH_NO_SUBSCRIBERS", "There are no active browser subscriptions. No messages were sent.");
  const queuedAt = new Date(), expiresAt = new Date(queuedAt.getTime() + ttl * 1000);
  // A unique (notification,subscription) constraint is the final duplicate guard.
  for (let i = 0; i < active.length; i += 500) await tx.insert(deliveries).values(active.slice(i, i + 500).map((sub) => ({ notificationId: row.id, subscriptionId: sub.id, expiresAt }))).onConflictDoNothing();
  const [saved] = await tx.update(notifications).set({ status: "sending", queuedAt, version: row.version + 1, updatedAt: queuedAt, failureCode: null }).where(eq(notifications.id, row.id)).returning();
  return saved;
}
export async function sendPushNotification(actorId: string, id: string, version: number, database: PushDatabase = db) {
  const config = await readPushSettings(database);
  if (!config?.enabled || !pushSettingsDto(config).configured) throw new HttpError(409, "PUSH_DISABLED", "Initialize and enable Browser Push Notifications in Admin settings before sending.");
  return database.transaction(async (tx) => {
    const row = await requirePushNotification(tx, id, true);
    if (row.version !== version || !["draft", "scheduled"].includes(row.status)) throw new HttpError(409, "PUSH_ALREADY_QUEUED", "This notification changed or is already queued/sent. Refresh its status; it will not be sent twice.");
    const saved = await enqueuePushNotification(tx, row, config.ttlSeconds);
    await tx.insert(adminActivity).values({ actorUserId: actorId, action: "browser_push_queued", targetId: id });
    return saved;
  });
}
export async function deletePushNotification(actorId: string, id: string, version: number, database: PushDatabase = db) {
  await database.transaction(async (tx) => {
    const row = await requirePushNotification(tx, id, true);
    if (row.version !== version) throw new HttpError(409, "PUSH_EDIT_CONFLICT", "This notification changed. Refresh before deleting.");
    await tx.update(notifications).set({ deletedAt: new Date(), updatedAt: new Date(), version: row.version + 1 }).where(eq(notifications.id, id));
    await tx.update(deliveries).set({ status: "skipped", reason: "Notification removed before dispatch" }).where(and(eq(deliveries.notificationId, id), eq(deliveries.status, "pending")));
    await tx.insert(adminActivity).values({ actorUserId: actorId, action: "browser_push_deleted", targetId: id });
  });
}
export async function pushAnalytics(database: PushDatabase = db) {
  const [total] = await database.select({ value: count() }).from(subscriptions);
  const [active] = await database.select({ value: count() }).from(subscriptions).where(eq(subscriptions.active, true));
  const [sent] = await database.select({ value: sql<number>`count(DISTINCT ${deliveries.notificationId})::int` }).from(deliveries).where(eq(deliveries.status, "accepted"));
  return { totalSubscriptions: total.value, activeSubscriptions: active.value, sentNotifications: sent.value, counts: await pushCounts(database), generatedAt: new Date() };
}
