import { and, asc, eq, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import * as webpush from "web-push";
import { browserPushDeliveries as deliveries, browserPushNotifications as notifications, browserPushSubscriptions as subscriptions, db } from "@workspace/db";
import { audienceWhereClause, enqueuePushNotification, pushCounts, pushSettingsDto, readPushSettings, type PushAudienceType, type PushDatabase } from "./browser-push-service";
import { openPushSecret, pushReceiptToken, type StoredPushSubscription } from "./browser-push-security";
import { logger } from "./logger";
import { cleanupPushUploads } from "./browser-push-storage";

export type PushTransport = typeof webpush.sendNotification;
export async function processBrowserPush(database: PushDatabase = db, transport: PushTransport = webpush.sendNotification, now = new Date()) {
  // A crashed or interrupted HTTP submission is uncertain, not silently retried:
  // Web Push offers no exactly-once provider submission/idempotency primitive.
  await database.update(deliveries).set({ status: "unknown", reason: "Submission interrupted; not retried to prevent duplicate delivery" })
    .where(and(eq(deliveries.status, "attempting"), lt(deliveries.attemptedAt, new Date(now.getTime() - 60_000))));
  await database.update(deliveries).set({ status: "skipped", reason: "Notification expired before dispatch" })
    .where(and(eq(deliveries.status, "pending"), lte(deliveries.expiresAt, now)));
  await finishPushBatches(database);
  const config = await readPushSettings(database);
  if (!config?.enabled || !pushSettingsDto(config).configured) return;
  const privateKey = openPushSecret(config.privateKeyCipher!);
  await database.transaction(async (tx) => {
    const scheduled = await tx.select().from(notifications).where(and(
      eq(notifications.status, "scheduled"), lte(notifications.scheduledAt, now), isNull(notifications.deletedAt), isNull(notifications.archivedAt),
    )).limit(10).for("update", { skipLocked: true });
    for (const row of scheduled) {
      const audienceType = (row.audienceType as PushAudienceType) ?? "all_subscribed";
      const [active] = await tx.select({ id: subscriptions.id }).from(subscriptions).where(audienceWhereClause(audienceType, now)).limit(1);
      if (!active) {
        await tx.update(notifications).set({ status: "failed", failureCode: "PUSH_NO_SUBSCRIBERS", finishedAt: now, updatedAt: now, version: row.version + 1 }).where(eq(notifications.id, row.id));
      } else await enqueuePushNotification(tx, row, config.ttlSeconds);
    }
  });
  const pending = await database.transaction(async (tx) => {
    const rows = await tx.select().from(deliveries).where(eq(deliveries.status, "pending")).orderBy(asc(deliveries.createdAt), asc(deliveries.id)).limit(20).for("update", { skipLocked: true });
    for (const row of rows) await tx.update(deliveries).set({ status: "attempting", attemptedAt: now }).where(eq(deliveries.id, row.id));
    return rows;
  });
  await Promise.all(pending.map(async (delivery) => {
    const [[notification], [sub], latestSettings] = await Promise.all([
      database.select().from(notifications).where(eq(notifications.id, delivery.notificationId)).limit(1),
      database.select().from(subscriptions).where(eq(subscriptions.id, delivery.subscriptionId)).limit(1),
      readPushSettings(database),
    ]);
    if (!notification || notification.deletedAt || !sub?.active || !latestSettings?.enabled || delivery.expiresAt <= now) {
      await database.update(deliveries).set({ status: "skipped", reason: "Disabled, removed or expired before dispatch" }).where(and(eq(deliveries.id, delivery.id), eq(deliveries.status, "attempting")));
      return;
    }
    const mediaUrl = notification.mediaId ? `/api/browser-push/media/${notification.mediaId}` : null;
    const payload = JSON.stringify({
      notificationId: notification.id, deliveryId: delivery.id, title: notification.title, body: notification.message,
      destinationUrl: notification.destinationUrl ?? "/", icon: notification.mediaKind === "icon" && mediaUrl ? mediaUrl : "/brand/icon-192.png",
      image: notification.mediaKind === "image" ? mediaUrl : null, token: pushReceiptToken(delivery.id),
      expiresAt: delivery.expiresAt.toISOString(),
    });
    try {
      const subscription = JSON.parse(openPushSecret(sub.subscriptionCipher)) as StoredPushSubscription;
      const result = await transport(subscription, payload, {
        vapidDetails: { subject: config.contactSubject, publicKey: config.publicKey!, privateKey },
        TTL: Math.max(1, Math.ceil((delivery.expiresAt.getTime() - Date.now()) / 1000)),
        timeout: 10_000, urgency: "normal",
      });
      if (result.statusCode < 200 || result.statusCode >= 300) throw { statusCode: result.statusCode };
      await database.update(deliveries).set({ status: "accepted", httpStatus: result.statusCode, acceptedAt: new Date(), reason: "Accepted by push service; OS display is not confirmed" })
        .where(and(eq(deliveries.id, delivery.id), inArray(deliveries.status, ["attempting", "unknown"])));
    } catch (error) {
      // Never log provider bodies, endpoints, keys, payloads or capability tokens.
      const statusCode = Number((error as { statusCode?: number })?.statusCode) || null;
      const rawCode = (error as { code?: unknown })?.code;
      const code = typeof rawCode === "string" && /^[A-Z0-9_]{1,64}$/.test(rawCode) ? ` (${rawCode})` : "";
      await database.update(deliveries).set({
        status: statusCode ? "failed" : "unknown", httpStatus: statusCode,
        reason: statusCode ? `Push service rejected the request (HTTP ${statusCode})` : `Submission outcome unknown${code}; not retried to prevent duplicates`,
      }).where(and(eq(deliveries.id, delivery.id), inArray(deliveries.status, ["attempting", "unknown"])));
      if (statusCode === 404 || statusCode === 410) await database.update(subscriptions).set({ active: false, disabledReason: "Push subscription expired", updatedAt: new Date() }).where(eq(subscriptions.id, sub.id));
    }
  }));
  await finishPushBatches(database, [...new Set(pending.map((d) => d.notificationId))]);
}
async function finishPushBatches(database: PushDatabase, touched: string[] = []) {
  const sending = await database.select().from(notifications).where(or(eq(notifications.status, "sending"), touched.length ? inArray(notifications.id, touched) : undefined)).limit(100);
  for (const row of sending) {
    const counts = await pushCounts(database, row.id);
    if (counts.pending || counts.attempting) continue;
    const status = counts.accepted ? counts.failed || counts.unknown || counts.skipped ? "partial" : "sent" : "failed";
    if (row.status === status) continue;
    await database.update(notifications).set({ status, finishedAt: new Date(), updatedAt: new Date(), version: sql`${notifications.version} + 1`, failureCode: counts.accepted ? null : "PUSH_NO_ACCEPTED_DELIVERIES" })
      .where(and(eq(notifications.id, row.id), eq(notifications.version, row.version)));
  }
}
export function startBrowserPushWorker() {
  let running = false, ticks = 0;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await processBrowserPush();
      if (++ticks % 20 === 0) await cleanupPushUploads();
    } catch { logger.error({ code: "BROWSER_PUSH_WORKER_FAILED" }, "Browser push processing failed; inspect configuration and database availability. Credentials were not logged."); }
    finally { running = false; }
  };
  const timer = setInterval(() => { void tick(); }, 3000);
  timer.unref(); void tick();
  return () => clearInterval(timer);
}
