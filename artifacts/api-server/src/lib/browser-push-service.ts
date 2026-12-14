import { createECDH, randomBytes } from "node:crypto";
import { and, count, desc, eq, gte, inArray, isNotNull, isNull, like, sql } from "drizzle-orm";
import * as webpush from "web-push";
import {
  adminActivity,
  browserPushCategories as categories,
  browserPushDeliveries as deliveries,
  browserPushMedia as media,
  browserPushNotifications as notifications,
  browserPushSettings as settings,
  browserPushSubscriptions as subscriptions,
  db,
} from "@workspace/db";
import { HttpError } from "../middlewares/errors";
import { openPushSecret, sealPushSecret, validatePushDestination, validatePushSubject } from "./browser-push-security";
import { createProjectAssetReadUrl } from "./project-asset-storage";

export type PushDatabase = typeof db;
export type PushTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type PushNotification = typeof notifications.$inferSelect;
export type PushAudienceType = "all_subscribed" | "signed_in_users" | "active_recent_30d";
export type PushWrite = {
  title: string;
  message: string;
  destinationUrl: string | null;
  categoryId?: string | null;
  audienceType?: PushAudienceType;
  mediaId: string | null;
  mediaKind: string;
  status: string;
  scheduledAt: Date | null;
};

export const DEFAULT_PUSH_CATEGORIES = [
  { slug: "general-announcement", name: "General Announcement", description: "Platform-wide announcements and general news.", sortOrder: 10 },
  { slug: "new-airdrop-project", name: "New Airdrop Project", description: "Newly approved airdrop project launches.", sortOrder: 20 },
  { slug: "project-update", name: "Project Update", description: "Schedule, task, or requirement updates for listed projects.", sortOrder: 30 },
  { slug: "e-voting-announcement", name: "E-Voting Announcement", description: "Community E-Voting ballot openings and reminders.", sortOrder: 40 },
  { slug: "e-voting-result", name: "E-Voting Result", description: "Finalized community E-Voting decisions.", sortOrder: 50 },
  { slug: "reward-update", name: "Reward Update", description: "Reward pool and eligibility announcements.", sortOrder: 60 },
  { slug: "claim-update", name: "Claim Update", description: "Claim window openings and claim status notices.", sortOrder: 70 },
  { slug: "important-announcement", name: "Important Announcement", description: "High-priority security or operational notices.", sortOrder: 80 },
  { slug: "custom-notification", name: "Custom Notification", description: "Admin-authored custom announcements.", sortOrder: 90 },
] as const;

export const pushAssetScope = (id: string) => `push-${id}`;

function slugifyCategory(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  return base || `category-${randomBytes(3).toString("hex")}`;
}

export async function ensureDefaultPushCategories(database: PushDatabase | PushTransaction = db) {
  await database.insert(categories).values(
    DEFAULT_PUSH_CATEGORIES.map((item) => ({
      slug: item.slug,
      name: item.name,
      description: item.description,
      enabled: true,
      isSystem: true,
      sortOrder: item.sortOrder,
    })),
  ).onConflictDoNothing({ target: categories.slug });
}

export async function listPushCategories(database: PushDatabase = db) {
  await ensureDefaultPushCategories(database);
  const rows = await database.select().from(categories).orderBy(categories.sortOrder, categories.name);
  const usageRows = await database.select({
    categoryId: notifications.categoryId,
    total: count(),
  }).from(notifications).where(and(isNull(notifications.deletedAt), isNotNull(notifications.categoryId))).groupBy(notifications.categoryId);
  const usage = new Map<string, number>(usageRows.filter((r) => r.categoryId).map((r) => [r.categoryId!, r.total]));
  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    enabled: row.enabled,
    isSystem: row.isSystem,
    sortOrder: row.sortOrder,
    notificationCount: usage.get(row.id) ?? 0,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

export async function createPushCategory(
  actorId: string,
  input: { name: string; description?: string | null; enabled: boolean },
  database: PushDatabase = db,
) {
  const name = input.name.trim();
  const description = input.description?.trim() || null;
  if (name.length < 2) throw new HttpError(400, "PUSH_CATEGORY_NAME_INVALID", "Enter a category name with at least 2 characters.");
  await ensureDefaultPushCategories(database);
  const baseSlug = slugifyCategory(name);
  return database.transaction(async (tx) => {
    const [existingSlug] = await tx.select({ id: categories.id }).from(categories).where(eq(categories.slug, baseSlug)).limit(1);
    const slug = existingSlug ? `${baseSlug}-${randomBytes(2).toString("hex")}` : baseSlug;
    const [row] = await tx.insert(categories).values({
      slug,
      name,
      description,
      enabled: input.enabled,
      isSystem: false,
      sortOrder: 100,
      createdBy: actorId,
    }).returning();
    await tx.insert(adminActivity).values({ actorUserId: actorId, action: "browser_push_category_created", targetId: row.id });
    return { ...row, notificationCount: 0 };
  });
}

export async function updatePushCategory(
  actorId: string,
  categoryId: string,
  input: { name: string; description?: string | null; enabled: boolean },
  database: PushDatabase = db,
) {
  const name = input.name.trim();
  const description = input.description?.trim() || null;
  if (name.length < 2) throw new HttpError(400, "PUSH_CATEGORY_NAME_INVALID", "Enter a category name with at least 2 characters.");
  return database.transaction(async (tx) => {
    const [current] = await tx.select().from(categories).where(eq(categories.id, categoryId)).limit(1);
    if (!current) throw new HttpError(404, "PUSH_CATEGORY_NOT_FOUND", "Category not found.");
    const [row] = await tx.update(categories).set({
      name,
      description,
      enabled: input.enabled,
      updatedAt: new Date(),
    }).where(eq(categories.id, categoryId)).returning();
    await tx.insert(adminActivity).values({ actorUserId: actorId, action: "browser_push_category_updated", targetId: row.id });
    const [usage] = await tx.select({ total: count() }).from(notifications).where(and(eq(notifications.categoryId, categoryId), isNull(notifications.deletedAt)));
    return { ...row, notificationCount: usage?.total ?? 0 };
  });
}

export async function deletePushCategory(actorId: string, categoryId: string, database: PushDatabase = db) {
  await database.transaction(async (tx) => {
    const [current] = await tx.select().from(categories).where(eq(categories.id, categoryId)).limit(1);
    if (!current) throw new HttpError(404, "PUSH_CATEGORY_NOT_FOUND", "Category not found.");
    const [usage] = await tx.select({ total: count() }).from(notifications).where(eq(notifications.categoryId, categoryId));
    if ((usage?.total ?? 0) > 0) {
      throw new HttpError(409, "PUSH_CATEGORY_IN_USE", "This category is used by existing notifications. Disable it instead of deleting it so historical records remain intact.");
    }
    await tx.delete(categories).where(eq(categories.id, categoryId));
    await tx.insert(adminActivity).values({ actorUserId: actorId, action: "browser_push_category_deleted", targetId: categoryId });
  });
}

export function audienceWhereClause(audienceType: PushAudienceType, now = new Date()) {
  if (audienceType === "signed_in_users") {
    return and(eq(subscriptions.active, true), isNotNull(subscriptions.userId));
  }
  if (audienceType === "active_recent_30d") {
    return and(eq(subscriptions.active, true), gte(subscriptions.updatedAt, new Date(now.getTime() - 30 * 86400_000)));
  }
  return eq(subscriptions.active, true);
}

export async function estimatePushAudience(audienceType: PushAudienceType = "all_subscribed", database: PushDatabase = db) {
  const where = audienceWhereClause(audienceType);
  const [row] = await database.select({
    eligibleSubscriptions: count(),
    estimatedUsers: sql<number>`count(DISTINCT ${subscriptions.userId})::int`,
  }).from(subscriptions).where(where);
  return {
    audienceType,
    eligibleSubscriptions: row?.eligibleSubscriptions ?? 0,
    estimatedUsers: row?.estimatedUsers ?? 0,
  };
}

export async function readPushSettings(database: PushDatabase = db) {
  const [row] = await database.select().from(settings).where(eq(settings.id, "primary")).limit(1);
  return row;
}

export async function readPushActivationHistory(database: PushDatabase = db) {
  const rows = await database.select().from(adminActivity).where(inArray(adminActivity.action, [
    "browser_push_initialized",
    "browser_push_enabled",
    "browser_push_disabled",
    "browser_push_settings_updated",
    "browser_push_tested",
  ])).orderBy(desc(adminActivity.createdAt)).limit(15);
  return rows.map((row) => ({
    id: row.id,
    action: row.action,
    actorUserId: row.actorUserId,
    targetId: row.targetId,
    createdAt: row.createdAt,
  }));
}

export function pushSettingsDto(
  row?: typeof settings.$inferSelect,
  activationHistory: Array<{ id: string; action: string; actorUserId: string | null; targetId: string | null; createdAt: Date }> = [],
) {
  let vapidStatus: "ready" | "missing" | "decryption_error" = "missing";
  if (row?.publicKey && row.privateKeyCipher) {
    try {
      vapidStatus = openPushSecret(row.privateKeyCipher) ? "ready" : "missing";
    } catch {
      vapidStatus = "decryption_error";
    }
  }
  const configured = vapidStatus === "ready";
  return {
    enabled: row?.enabled ?? false,
    configured,
    publicKey: row?.publicKey ?? null,
    contactSubject: row?.contactSubject ?? "mailto:contact@airdroplaunchpad.com",
    ttlSeconds: row?.ttlSeconds ?? 86400,
    vapidStatus,
    serviceWorkerPath: "/push-sw.js",
    backendWorkerStatus: "running",
    lastTestAt: row?.lastTestAt ?? null,
    lastTestStatus: row?.lastTestStatus ?? null,
    lastTestMessage: row?.lastTestMessage ?? null,
    activationHistory,
  };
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
    const action = current?.enabled !== input.enabled
      ? (input.enabled ? "browser_push_enabled" : "browser_push_disabled")
      : "browser_push_settings_updated";
    await tx.insert(adminActivity).values({ actorUserId: actorId, action, targetId: "primary" });
    return row;
  });
}

export async function testPushConfiguration(actorId: string, database: PushDatabase = db) {
  const testedAt = new Date();
  const current = await readPushSettings(database);
  const dto = pushSettingsDto(current);
  if (!dto.configured || !current?.publicKey || !current?.privateKeyCipher) {
    const message = dto.vapidStatus === "decryption_error"
      ? "VAPID private key could not be decrypted with the active server secret."
      : "VAPID keys are not initialized yet. Initialize keys before running a test.";
    if (current) {
      await database.update(settings).set({ lastTestAt: testedAt, lastTestStatus: "failed", lastTestMessage: message, updatedAt: testedAt }).where(eq(settings.id, "primary"));
    }
    return { ok: false, status: "failed" as const, message, testedAt };
  }
  try {
    const privateKey = openPushSecret(current.privateKeyCipher);
    const key = createECDH("prime256v1");
    key.generateKeys();
    const sampleSub = {
      endpoint: "https://fcm.googleapis.com/fcm/send/offline-vapid-verification-only",
      keys: { p256dh: key.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") },
    };
    const wire = webpush.generateRequestDetails(sampleSub, JSON.stringify({ title: "Configuration test", body: "VAPID signing and payload encryption verified." }), {
      vapidDetails: { subject: current.contactSubject, publicKey: current.publicKey, privateKey },
      TTL: current.ttlSeconds,
    });
    const authHeader = String(wire.headers.Authorization ?? wire.headers.authorization ?? "");
    if (!wire.body?.length || !/^vapid /i.test(authHeader)) {
      throw new Error("Signed Web Push request could not be generated.");
    }
    const message = "VAPID key decryption, JWT signing, and Web Push payload encryption passed. No subscribers were messaged.";
    await database.transaction(async (tx) => {
      await tx.update(settings).set({ lastTestAt: testedAt, lastTestStatus: "passed", lastTestMessage: message, updatedAt: testedAt }).where(eq(settings.id, "primary"));
      await tx.insert(adminActivity).values({ actorUserId: actorId, action: "browser_push_tested", targetId: "primary" });
    });
    return { ok: true, status: "passed" as const, message, testedAt };
  } catch {
    const message = "VAPID signing verification failed. Check the contact subject and server encryption secret.";
    await database.update(settings).set({ lastTestAt: testedAt, lastTestStatus: "failed", lastTestMessage: message, updatedAt: testedAt }).where(eq(settings.id, "primary"));
    return { ok: false, status: "failed" as const, message, testedAt };
  }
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
  let categoryName = row.categoryNameSnapshot ?? null;
  if (!categoryName && row.categoryId) {
    const [cat] = await database.select({ name: categories.name }).from(categories).where(eq(categories.id, row.categoryId)).limit(1);
    categoryName = cat?.name ?? null;
  }
  return {
    id: row.id,
    version: row.version,
    title: row.title,
    message: row.message,
    destinationUrl: row.destinationUrl,
    categoryId: row.categoryId,
    categoryName,
    audienceType: (row.audienceType as PushAudienceType) ?? "all_subscribed",
    mediaId: row.mediaId,
    mediaKind: row.mediaKind,
    mediaPreviewUrl,
    status: row.status,
    scheduledAt: row.scheduledAt,
    queuedAt: row.queuedAt,
    finishedAt: row.finishedAt,
    cancelledAt: row.cancelledAt,
    archivedAt: row.archivedAt,
    failureCode: row.failureCode,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    counts: await pushCounts(database, row.id),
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
  const audienceType: PushAudienceType = input.audienceType ?? "all_subscribed";
  return { ...input, title, message, destinationUrl, audienceType, categoryId: input.categoryId ?? null, scheduledAt: input.status === "scheduled" ? input.scheduledAt : null };
}

export async function savePushNotification(actorId: string, input: PushWrite, database: PushDatabase = db, id?: string, expectedVersion?: number) {
  const values = validatePushWrite(input);
  return database.transaction(async (tx) => {
    const current = id ? await requirePushNotification(tx, id, true) : null;
    if (current && (current.version !== expectedVersion || !["draft", "scheduled"].includes(current.status) || current.archivedAt)) {
      throw new HttpError(409, "PUSH_EDIT_CONFLICT", "This notification changed or has already entered delivery. Refresh it; sent or archived content cannot be edited.");
    }
    let categoryNameSnapshot = current?.categoryNameSnapshot ?? null;
    if (values.categoryId) {
      const [cat] = await tx.select().from(categories).where(eq(categories.id, values.categoryId)).limit(1);
      if (!cat) throw new HttpError(400, "PUSH_CATEGORY_NOT_FOUND", "Select a valid notification category.");
      if (!cat.enabled && current?.categoryId !== values.categoryId) {
        throw new HttpError(400, "PUSH_CATEGORY_DISABLED", "Select an enabled notification category.");
      }
      categoryNameSnapshot = cat.name;
    } else if (values.categoryId === null) {
      categoryNameSnapshot = null;
    }
    if (values.mediaId) {
      const [image] = await tx.select().from(media).where(eq(media.id, values.mediaId)).limit(1);
      if (!image?.confirmedAt || image.notificationId !== id) throw new HttpError(400, "PUSH_MEDIA_NOT_READY", "Choose a confirmed image uploaded for this notification.");
    }
    const payload = { ...values, categoryNameSnapshot };
    const [row] = current ? await tx.update(notifications).set({ ...payload, version: current.version + 1, updatedAt: new Date() }).where(eq(notifications.id, current.id)).returning()
      : await tx.insert(notifications).values({ ...payload, createdBy: actorId }).returning();
    await tx.insert(adminActivity).values({ actorUserId: actorId, action: current ? "browser_push_updated" : "browser_push_created", targetId: row.id });
    return row;
  });
}

export async function duplicatePushNotification(actorId: string, id: string, database: PushDatabase = db) {
  return database.transaction(async (tx) => {
    const source = await requirePushNotification(tx, id);
    const copyTitle = `${source.title} (Copy)`.slice(0, 120);
    const [row] = await tx.insert(notifications).values({
      title: copyTitle,
      message: source.message,
      destinationUrl: source.destinationUrl,
      categoryId: source.categoryId,
      categoryNameSnapshot: source.categoryNameSnapshot,
      audienceType: source.audienceType,
      mediaId: null,
      mediaKind: source.mediaKind,
      status: "draft",
      scheduledAt: null,
      createdBy: actorId,
    }).returning();
    await tx.insert(adminActivity).values({ actorUserId: actorId, action: "browser_push_duplicated", targetId: row.id });
    return row;
  });
}

export async function cancelPushNotification(actorId: string, id: string, version: number, database: PushDatabase = db) {
  return database.transaction(async (tx) => {
    const row = await requirePushNotification(tx, id, true);
    if (row.version !== version) throw new HttpError(409, "PUSH_EDIT_CONFLICT", "This notification changed. Refresh before cancelling.");
    if (row.status !== "scheduled") throw new HttpError(409, "PUSH_CANCEL_NOT_ALLOWED", "Only scheduled notifications can be cancelled before sending.");
    const now = new Date();
    const [saved] = await tx.update(notifications).set({
      status: "cancelled",
      scheduledAt: null,
      cancelledAt: now,
      version: row.version + 1,
      updatedAt: now,
    }).where(eq(notifications.id, id)).returning();
    await tx.insert(adminActivity).values({ actorUserId: actorId, action: "browser_push_cancelled", targetId: id });
    return saved;
  });
}

export async function archivePushNotification(actorId: string, id: string, version: number, database: PushDatabase = db) {
  return database.transaction(async (tx) => {
    const row = await requirePushNotification(tx, id, true);
    if (row.version !== version) throw new HttpError(409, "PUSH_EDIT_CONFLICT", "This notification changed. Refresh before archiving.");
    if (row.status === "sending" || row.status === "queued") {
      throw new HttpError(409, "PUSH_ARCHIVE_NOT_ALLOWED", "Wait until sending finishes before archiving this notification.");
    }
    if (row.status === "scheduled") {
      throw new HttpError(409, "PUSH_ARCHIVE_NOT_ALLOWED", "Cancel the scheduled notification before archiving it.");
    }
    const now = new Date();
    const [saved] = await tx.update(notifications).set({
      archivedAt: now,
      version: row.version + 1,
      updatedAt: now,
    }).where(eq(notifications.id, id)).returning();
    await tx.insert(adminActivity).values({ actorUserId: actorId, action: "browser_push_archived", targetId: id });
    return saved;
  });
}

export async function restorePushNotification(actorId: string, id: string, version: number, database: PushDatabase = db) {
  return database.transaction(async (tx) => {
    const row = await requirePushNotification(tx, id, true);
    if (row.version !== version) throw new HttpError(409, "PUSH_EDIT_CONFLICT", "This notification changed. Refresh before restoring.");
    if (!row.archivedAt) throw new HttpError(409, "PUSH_NOT_ARCHIVED", "This notification is not archived.");
    const now = new Date();
    const [saved] = await tx.update(notifications).set({
      archivedAt: null,
      version: row.version + 1,
      updatedAt: now,
    }).where(eq(notifications.id, id)).returning();
    await tx.insert(adminActivity).values({ actorUserId: actorId, action: "browser_push_restored", targetId: id });
    return saved;
  });
}

export async function enqueuePushNotification(tx: PushTransaction, row: PushNotification, ttl: number) {
  const audienceType = (row.audienceType as PushAudienceType) ?? "all_subscribed";
  const active = await tx.select({ id: subscriptions.id }).from(subscriptions).where(audienceWhereClause(audienceType));
  if (!active.length) throw new HttpError(409, "PUSH_NO_SUBSCRIBERS", "There are no active browser subscriptions matching the selected audience. No messages were sent.");
  const queuedAt = new Date(), expiresAt = new Date(queuedAt.getTime() + ttl * 1000);
  // A unique (notification,subscription) constraint is the final duplicate guard.
  for (let i = 0; i < active.length; i += 500) {
    await tx.insert(deliveries).values(active.slice(i, i + 500).map((sub) => ({ notificationId: row.id, subscriptionId: sub.id, expiresAt }))).onConflictDoNothing();
  }
  const [saved] = await tx.update(notifications).set({ status: "sending", queuedAt, version: row.version + 1, updatedAt: queuedAt, failureCode: null }).where(eq(notifications.id, row.id)).returning();
  return saved;
}

export async function sendPushNotification(actorId: string, id: string, version: number, database: PushDatabase = db) {
  const config = await readPushSettings(database);
  if (!config?.enabled || !pushSettingsDto(config).configured) throw new HttpError(409, "PUSH_DISABLED", "Initialize and enable Browser Push Notifications in Admin settings before sending.");
  return database.transaction(async (tx) => {
    const row = await requirePushNotification(tx, id, true);
    if (row.version !== version || !["draft", "scheduled"].includes(row.status) || row.archivedAt) {
      throw new HttpError(409, "PUSH_ALREADY_QUEUED", "This notification changed or is already queued/sent. Refresh its status; it will not be sent twice.");
    }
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
  const [[subStats], [notifStats], [sent], configRow, recentRows, deliveryCounts] = await Promise.all([
    database.select({
      totalSubscriptions: count(),
      activeSubscriptions: sql<number>`count(*) FILTER (WHERE ${subscriptions.active} = true)::int`,
      totalSubscribedUsers: sql<number>`count(DISTINCT ${subscriptions.userId}) FILTER (WHERE ${subscriptions.active} = true AND ${subscriptions.userId} IS NOT NULL)::int`,
      invalidSubscriptionsRemoved: sql<number>`count(*) FILTER (WHERE ${subscriptions.active} = false AND ${subscriptions.disabledReason} = 'Push subscription expired')::int`,
    }).from(subscriptions),
    database.select({
      notificationsCreated: count(),
      draftCount: sql<number>`count(*) FILTER (WHERE ${notifications.status} = 'draft' AND ${notifications.archivedAt} IS NULL)::int`,
      scheduledCount: sql<number>`count(*) FILTER (WHERE ${notifications.status} = 'scheduled' AND ${notifications.archivedAt} IS NULL)::int`,
      sendingCount: sql<number>`count(*) FILTER (WHERE ${notifications.status} IN ('queued','sending') AND ${notifications.archivedAt} IS NULL)::int`,
      partialCount: sql<number>`count(*) FILTER (WHERE ${notifications.status} = 'partial' AND ${notifications.archivedAt} IS NULL)::int`,
      failedCount: sql<number>`count(*) FILTER (WHERE ${notifications.status} = 'failed' AND ${notifications.archivedAt} IS NULL)::int`,
      cancelledCount: sql<number>`count(*) FILTER (WHERE ${notifications.status} = 'cancelled' AND ${notifications.archivedAt} IS NULL)::int`,
      archivedCount: sql<number>`count(*) FILTER (WHERE ${notifications.archivedAt} IS NOT NULL)::int`,
    }).from(notifications).where(isNull(notifications.deletedAt)),
    database.select({ value: sql<number>`count(DISTINCT ${deliveries.notificationId})::int` }).from(deliveries).where(eq(deliveries.status, "accepted")),
    readPushSettings(database),
    database.select().from(adminActivity).where(like(adminActivity.action, "browser_push_%")).orderBy(desc(adminActivity.createdAt)).limit(10),
    pushCounts(database),
  ]);
  const settingsInfo = pushSettingsDto(configRow);
  return {
    totalSubscribedUsers: subStats?.totalSubscribedUsers ?? 0,
    totalSubscriptions: subStats?.totalSubscriptions ?? 0,
    activeSubscriptions: subStats?.activeSubscriptions ?? 0,
    invalidSubscriptionsRemoved: subStats?.invalidSubscriptionsRemoved ?? 0,
    notificationsCreated: notifStats?.notificationsCreated ?? 0,
    draftCount: notifStats?.draftCount ?? 0,
    scheduledCount: notifStats?.scheduledCount ?? 0,
    sendingCount: notifStats?.sendingCount ?? 0,
    sentNotifications: sent?.value ?? 0,
    partialCount: notifStats?.partialCount ?? 0,
    failedCount: notifStats?.failedCount ?? 0,
    cancelledCount: notifStats?.cancelledCount ?? 0,
    archivedCount: notifStats?.archivedCount ?? 0,
    activationStatus: { configured: settingsInfo.configured, enabled: settingsInfo.enabled },
    recentActivity: recentRows.map((row) => ({
      id: row.id,
      action: row.action,
      actorUserId: row.actorUserId,
      targetId: row.targetId,
      createdAt: row.createdAt,
    })),
    counts: deliveryCounts,
    generatedAt: new Date(),
  };
}
