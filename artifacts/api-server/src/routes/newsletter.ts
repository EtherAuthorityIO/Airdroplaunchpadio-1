import { Router, type IRouter, type Response } from "express";
import { and, count, desc, eq, gte, ilike, inArray, ne, sql } from "drizzle-orm";
import {
  ConfirmNewsletterSubscriptionBody,
  ConfirmNewsletterSubscriptionResponse,
  CreateNewsletterSubscriptionBody,
  CreateNewsletterSubscriptionResponse,
  ExportAdminNewsletterSubscribersQueryParams,
  ExportAdminNewsletterSubscribersResponse,
  ListAdminNewsletterSubscribersQueryParams,
  ListAdminNewsletterSubscribersResponse,
  ListAdminNewsletterUnsubscribesQueryParams,
  ListAdminNewsletterUnsubscribesResponse,
  RemoveAdminNewsletterSubscriberParams,
  RemoveAdminNewsletterSubscriberResponse,
  UnsubscribeNewsletterSubscriberBody,
  UnsubscribeNewsletterSubscriberResponse,
  UpdateAdminNewsletterSubscriberBody,
  UpdateAdminNewsletterSubscriberParams,
  UpdateAdminNewsletterSubscriberResponse,
  ViewNewsletterConfirmationQueryParams,
  ViewNewsletterUnsubscribeQueryParams,
} from "@workspace/api-zod";
import {
  adminActivity,
  appUsers,
  db,
  newsletterDeliveryJobs,
  newsletterRateEvents,
  newsletterSubscribers,
  newsletterSubscriptionEvents,
  newsletterSuppressions,
} from "@workspace/db";
import { requireAdmin } from "../lib/authz";
import { normalizeEmailAddress } from "../lib/email-address";
import {
  newsletterEmailHash,
  newsletterSecret,
  trustedEmailOrigin,
  verifyNewsletterCapability,
} from "../lib/newsletter-security";
import { HttpError } from "../middlewares/errors";

const CONFIRMATION_LIFETIME_MS = 24 * 60 * 60 * 1000;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const EMAIL_REQUEST_LIMIT = 3;
const IP_REQUEST_LIMIT = 15;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ACCOUNT_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

function htmlEncode(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character] ?? character);
}

function actionPage(title: string, message: string, action?: { path: string; fields: Record<string, string>; button: string }): string {
  const form = action
    ? `<form method="post" action="${htmlEncode(action.path)}">${Object.entries(action.fields)
      .map(([name, value]) => `<input type="hidden" name="${htmlEncode(name)}" value="${htmlEncode(value)}">`).join("")}<button type="submit">${htmlEncode(action.button)}</button></form>`
    : "";
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${htmlEncode(title)} · Airdrop Launchpad</title><body><main><p>Airdrop Launchpad</p><h1>${htmlEncode(title)}</h1><p>${htmlEncode(message)}</p>${form}<p><a href="/">Return to Airdrop Launchpad</a></p></main></body></html>`;
}

function sendActionPage(res: Response, status: number, html: string): void {
  res.status(status)
    .type("html")
    .setHeader("Cache-Control", "no-store")
    .setHeader("Referrer-Policy", "no-referrer")
    .setHeader("X-Robots-Tag", "noindex, nofollow")
    .send(html);
}

function escapeLike(value: string): string {
  return value.trim().replace(/[\\%_]/g, (character) => `\\${character}`);
}

function subscriberView(
  subscriber: typeof newsletterSubscribers.$inferSelect,
  delivery?: typeof newsletterDeliveryJobs.$inferSelect,
) {
  return {
    id: subscriber.id,
    email: subscriber.email,
    status: subscriber.status as "pending" | "active" | "deactivated" | "unsubscribed",
    consentedAt: subscriber.consentedAt.toISOString(),
    confirmedAt: subscriber.confirmedAt?.toISOString() ?? null,
    unsubscribedAt: subscriber.unsubscribedAt?.toISOString() ?? null,
    deliveryStatus: delivery?.status as "queued" | "sending" | "accepted" | "failed" | undefined ?? null,
    deliveryAcceptedAt: delivery?.acceptedAt?.toISOString() ?? null,
    lastDeliveryError: delivery?.lastError ?? null,
    createdAt: subscriber.createdAt.toISOString(),
    updatedAt: subscriber.updatedAt.toISOString(),
  };
}

async function latestDeliveryBySubscriber(subscriberIds: string[], database: typeof db = db) {
  if (subscriberIds.length === 0) return new Map<string, typeof newsletterDeliveryJobs.$inferSelect>();
  const jobs = await database.select().from(newsletterDeliveryJobs)
    .where(inArray(newsletterDeliveryJobs.subscriberId, subscriberIds))
    .orderBy(desc(newsletterDeliveryJobs.confirmationVersion), desc(newsletterDeliveryJobs.createdAt));
  const latest = new Map<string, typeof newsletterDeliveryJobs.$inferSelect>();
  for (const job of jobs) if (!latest.has(job.subscriberId)) latest.set(job.subscriberId, job);
  return latest;
}

async function insertSuppression(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  canonicalEmailHash: string,
  reason: "unsubscribed" | "admin_removed",
  now: Date,
) {
  await tx.insert(newsletterSuppressions).values({ canonicalEmailHash, reason, createdAt: now })
    .onConflictDoUpdate({
      target: newsletterSuppressions.canonicalEmailHash,
      set: { reason, createdAt: now },
    });
}

async function recordSubscriptionEvent(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  values: {
    subscriberId?: string | null;
    email: string;
    canonicalEmailHash: string;
    action: "requested" | "confirmed" | "unsubscribed" | "admin_activated" | "admin_deactivated" | "admin_removed";
    actorUserId?: string | null;
    createdAt: Date;
  },
) {
  await tx.insert(newsletterSubscriptionEvents).values(values);
}

async function revokeMarketingForCanonicalEmail(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  canonicalEmail: string,
  email: string,
  canonicalEmailHash: string,
  now: Date,
  actorUserId: string | null = null,
) {
  await insertSuppression(tx, canonicalEmailHash, "unsubscribed", now);
  await tx.update(appUsers).set({
    marketingSubscribed: false,
    marketingSubscribedAt: null,
    updatedAt: now,
  }).where(eq(appUsers.normalizedEmail, canonicalEmail));
  const [subscriber] = await tx.select().from(newsletterSubscribers)
    .where(eq(newsletterSubscribers.canonicalEmail, canonicalEmail))
    .for("update")
    .limit(1);
  if (subscriber) {
    await tx.update(newsletterSubscribers).set({
      status: "unsubscribed",
      unsubscribedAt: now,
      confirmationExpiresAt: null,
      updatedAt: now,
    }).where(eq(newsletterSubscribers.id, subscriber.id));
  }
  await recordSubscriptionEvent(tx, {
    subscriberId: subscriber?.id ?? null,
    email,
    canonicalEmailHash,
    action: "unsubscribed",
    actorUserId,
    createdAt: now,
  });
}

function parseSubscriberId(value: string): string {
  if (!UUID_PATTERN.test(value)) throw new HttpError(400, "INVALID_NEWSLETTER_LINK", "This newsletter link is invalid.");
  return value;
}

function parseAccountId(value: string): string {
  if (!ACCOUNT_ID_PATTERN.test(value)) throw new HttpError(400, "INVALID_NEWSLETTER_LINK", "This newsletter link is invalid.");
  return value;
}

export function createNewsletterRouter(database: typeof db = db): IRouter {
const router: IRouter = Router();

router.post("/newsletter/subscriptions", async (req, res): Promise<void> => {
  const parsed = CreateNewsletterSubscriptionBody.safeParse(req.body);
  if (!parsed.success || parsed.data.consent !== true) {
    throw new HttpError(400, "NEWSLETTER_CONSENT_REQUIRED", "Enter a valid email address and confirm the newsletter consent checkbox.");
  }
  const email = parsed.data.email.trim().toLowerCase();
  const canonicalEmail = normalizeEmailAddress(email);
  const secret = newsletterSecret();
  const emailHash = newsletterEmailHash(secret, canonicalEmail);
  const ipHash = newsletterEmailHash(secret, `ip:${req.ip || req.socket.remoteAddress || "unknown"}`);
  const origin = trustedEmailOrigin(req);
  const now = new Date();
  const since = new Date(now.getTime() - RATE_WINDOW_MS);

  await database.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${emailHash}))`);
    const [emailRate] = await tx.select({ total: count() }).from(newsletterRateEvents)
      .where(and(eq(newsletterRateEvents.emailHash, emailHash), gte(newsletterRateEvents.createdAt, since)));
    const [ipRate] = await tx.select({ total: count() }).from(newsletterRateEvents)
      .where(and(eq(newsletterRateEvents.ipHash, ipHash), gte(newsletterRateEvents.createdAt, since)));
    if (Number(emailRate?.total ?? 0) >= EMAIL_REQUEST_LIMIT || Number(ipRate?.total ?? 0) >= IP_REQUEST_LIMIT) {
      throw new HttpError(429, "NEWSLETTER_RATE_LIMITED", "Too many confirmation requests were made. Wait before trying again.");
    }
    await tx.insert(newsletterRateEvents).values({ emailHash, ipHash, createdAt: now });

    const [existing] = await tx.select().from(newsletterSubscribers)
      .where(eq(newsletterSubscribers.canonicalEmail, canonicalEmail))
      .for("update")
      .limit(1);
    if (existing?.status === "active" && existing.confirmedAt) {
      await recordSubscriptionEvent(tx, {
        subscriberId: existing.id, email: existing.email, canonicalEmailHash: emailHash,
        action: "requested", createdAt: now,
      });
      return;
    }

    const confirmationVersion = (existing?.confirmationVersion ?? 0) + 1;
    const confirmationExpiresAt = new Date(now.getTime() + CONFIRMATION_LIFETIME_MS);
    const [subscriber] = existing
      ? await tx.update(newsletterSubscribers).set({
        email,
        status: "pending",
        consentedAt: now,
        confirmedAt: null,
        confirmationVersion,
        confirmationExpiresAt,
        unsubscribedAt: null,
        updatedAt: now,
      }).where(eq(newsletterSubscribers.id, existing.id)).returning()
      : await tx.insert(newsletterSubscribers).values({
        email,
        canonicalEmail,
        status: "pending",
        consentedAt: now,
        confirmationVersion,
        confirmationExpiresAt,
        createdAt: now,
        updatedAt: now,
      }).returning();
    if (!subscriber) throw new HttpError(500, "NEWSLETTER_REQUEST_UNAVAILABLE", "The subscription request could not be saved.");

    await tx.insert(newsletterDeliveryJobs).values({
      subscriberId: subscriber.id,
      confirmationVersion,
      publicOrigin: origin,
      status: "queued",
      nextAttemptAt: now,
      createdAt: now,
      updatedAt: now,
    });
    await recordSubscriptionEvent(tx, {
      subscriberId: subscriber.id,
      email,
      canonicalEmailHash: emailHash,
      action: "requested",
      createdAt: now,
    });
  });

  res.status(202).json(CreateNewsletterSubscriptionResponse.parse({
    status: "accepted",
    message: "Request received. If this address still needs confirmation, check your inbox for a link. Already confirmed subscriptions remain active and are not duplicated.",
  }));
});

router.get("/newsletter/confirm", async (req, res): Promise<void> => {
  const parsed = ViewNewsletterConfirmationQueryParams.safeParse(req.query);
  if (!parsed.success) {
    sendActionPage(res, 404, actionPage("Link unavailable", "This confirmation link is invalid or no longer available."));
    return;
  }
  const { subscriberId, version, token } = parsed.data;
  const secret = newsletterSecret();
  if (!verifyNewsletterCapability(secret, "confirmation", subscriberId, token, version)) {
    sendActionPage(res, 404, actionPage("Link unavailable", "This confirmation link is invalid or no longer available."));
    return;
  }
  const [subscriber] = await database.select().from(newsletterSubscribers)
    .where(eq(newsletterSubscribers.id, subscriberId))
    .limit(1);
  if (!subscriber || subscriber.confirmationVersion !== version || subscriber.status === "removed") {
    sendActionPage(res, 404, actionPage("Link unavailable", "This confirmation link is invalid or no longer available."));
    return;
  }
  if (subscriber.status === "active" && subscriber.confirmedAt) {
    sendActionPage(res, 200, actionPage("Subscription confirmed", "This address is already confirmed."));
    return;
  }
  if (subscriber.status !== "pending" || !subscriber.confirmationExpiresAt || subscriber.confirmationExpiresAt <= new Date()) {
    sendActionPage(res, 410, actionPage("Link expired", "Request a new confirmation email from the newsletter form."));
    return;
  }
  sendActionPage(res, 200, actionPage(
    "Confirm your subscription",
    "Confirm that you want to receive Airdrop Launchpad newsletter email.",
    {
      path: "/api/newsletter/confirm",
      fields: { subscriberId, version: String(version), token },
      button: "Confirm subscription",
    },
  ));
});

router.post("/newsletter/confirm", async (req, res): Promise<void> => {
  const parsed = ConfirmNewsletterSubscriptionBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, "INVALID_NEWSLETTER_CONFIRMATION", "This confirmation link is invalid.");
  const { subscriberId: rawSubscriberId, version, token } = parsed.data;
  const subscriberId = parseSubscriberId(rawSubscriberId);
  const secret = newsletterSecret();
  if (!verifyNewsletterCapability(secret, "confirmation", subscriberId, token, version)) {
    throw new HttpError(400, "INVALID_NEWSLETTER_CONFIRMATION", "This confirmation link is invalid.");
  }
  const now = new Date();
  const confirmed = await database.transaction(async (tx) => {
    const [subscriber] = await tx.select().from(newsletterSubscribers)
      .where(eq(newsletterSubscribers.id, subscriberId))
      .for("update")
      .limit(1);
    if (!subscriber || subscriber.confirmationVersion !== version || subscriber.status === "removed") {
      throw new HttpError(410, "NEWSLETTER_CONFIRMATION_EXPIRED", "This confirmation link is no longer available.");
    }
    if (subscriber.status === "active" && subscriber.confirmedAt) {
      return { confirmedAt: subscriber.confirmedAt, email: subscriber.email, canonicalEmail: subscriber.canonicalEmail };
    }
    if (
      subscriber.status !== "pending"
      || !subscriber.confirmationExpiresAt
      || subscriber.confirmationExpiresAt <= now
    ) {
      throw new HttpError(410, "NEWSLETTER_CONFIRMATION_EXPIRED", "This confirmation link has expired. Request a new one.");
    }
    await tx.update(newsletterSubscribers).set({
      status: "active",
      confirmedAt: now,
      confirmationExpiresAt: null,
      unsubscribedAt: null,
      updatedAt: now,
    }).where(eq(newsletterSubscribers.id, subscriber.id));
    const emailHash = newsletterEmailHash(secret, subscriber.canonicalEmail);
    await tx.delete(newsletterSuppressions).where(eq(newsletterSuppressions.canonicalEmailHash, emailHash));
    await tx.update(appUsers).set({
      marketingSubscribed: true,
      marketingSubscribedAt: now,
      updatedAt: now,
    }).where(eq(appUsers.normalizedEmail, subscriber.canonicalEmail));
    await recordSubscriptionEvent(tx, {
      subscriberId: subscriber.id, email: subscriber.email, canonicalEmailHash: emailHash,
      action: "confirmed", createdAt: now,
    });
    return { confirmedAt: now, email: subscriber.email, canonicalEmail: subscriber.canonicalEmail };
  });

  const response = ConfirmNewsletterSubscriptionResponse.parse({
    status: "active",
    confirmedAt: confirmed.confirmedAt.toISOString(),
    message: "Your newsletter subscription is confirmed.",
  });
  if (req.is("application/x-www-form-urlencoded")) {
    sendActionPage(res, 200, actionPage("Subscription confirmed", "Your email address is confirmed for Airdrop Launchpad newsletter updates."));
    return;
  }
  res.json(response);
});

router.get("/newsletter/unsubscribe", async (req, res): Promise<void> => {
  const parsed = ViewNewsletterUnsubscribeQueryParams.safeParse(req.query);
  if (!parsed.success) {
    sendActionPage(res, 404, actionPage("Link unavailable", "This unsubscribe link is invalid or no longer available."));
    return;
  }
  const { subjectType, subjectId, token } = parsed.data;
  const validId = subjectType === "subscriber"
    ? UUID_PATTERN.test(subjectId)
    : ACCOUNT_ID_PATTERN.test(subjectId);
  const secret = newsletterSecret();
  if (!validId || !verifyNewsletterCapability(secret, "unsubscribe", `${subjectType}:${subjectId}`, token)) {
    sendActionPage(res, 404, actionPage("Link unavailable", "This unsubscribe link is invalid or no longer available."));
    return;
  }
  if (subjectType === "subscriber") {
    const [subscriber] = await database.select().from(newsletterSubscribers)
      .where(eq(newsletterSubscribers.id, subjectId))
      .limit(1);
    if (!subscriber) {
      sendActionPage(res, 200, actionPage("Subscription already removed", "No further newsletter email will be sent to this subscription."));
      return;
    }
  } else {
    const [account] = await database.select({ clerkUserId: appUsers.clerkUserId }).from(appUsers)
      .where(eq(appUsers.clerkUserId, subjectId))
      .limit(1);
    if (!account) {
      sendActionPage(res, 200, actionPage("Subscription already removed", "No further newsletter email will be sent to this account."));
      return;
    }
  }
  sendActionPage(res, 200, actionPage(
    "Unsubscribe from newsletter",
    "Confirm to stop future Airdrop Launchpad marketing email for this address. This does not change your sign-in account.",
    {
      path: "/api/newsletter/unsubscribe",
      fields: { subjectType, subjectId, token },
      button: "Unsubscribe",
    },
  ));
});

router.post("/newsletter/unsubscribe", async (req, res): Promise<void> => {
  const parsed = UnsubscribeNewsletterSubscriberBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, "INVALID_NEWSLETTER_UNSUBSCRIBE", "This unsubscribe link is invalid.");
  const { subjectType, subjectId, token } = parsed.data;
  const validId = subjectType === "subscriber"
    ? UUID_PATTERN.test(subjectId)
    : ACCOUNT_ID_PATTERN.test(subjectId);
  const secret = newsletterSecret();
  if (!validId || !verifyNewsletterCapability(secret, "unsubscribe", `${subjectType}:${subjectId}`, token)) {
    throw new HttpError(404, "NEWSLETTER_LINK_NOT_FOUND", "This unsubscribe link is invalid or no longer available.");
  }
  const now = new Date();
  await database.transaction(async (tx) => {
    if (subjectType === "subscriber") {
      const [subscriber] = await tx.select().from(newsletterSubscribers)
        .where(eq(newsletterSubscribers.id, subjectId))
        .for("update")
        .limit(1);
      if (!subscriber) return;
      const emailHash = newsletterEmailHash(secret, subscriber.canonicalEmail);
      await revokeMarketingForCanonicalEmail(
        tx, subscriber.canonicalEmail, subscriber.email, emailHash, now,
      );
      return;
    }

    const [account] = await tx.select().from(appUsers)
      .where(eq(appUsers.clerkUserId, subjectId))
      .for("update")
      .limit(1);
    if (!account?.email) return;
    const canonicalEmail = account.normalizedEmail || normalizeEmailAddress(account.email);
    const emailHash = newsletterEmailHash(secret, canonicalEmail);
    await revokeMarketingForCanonicalEmail(tx, canonicalEmail, account.email, emailHash, now);
  });

  if (req.is("application/x-www-form-urlencoded")) {
    sendActionPage(res, 200, actionPage("You are unsubscribed", "Your address has been removed from future marketing emails."));
    return;
  }
  res.json(UnsubscribeNewsletterSubscriberResponse.parse({
    status: "unsubscribed",
    message: "Your address has been removed from future marketing emails.",
  }));
});

router.get("/admin/newsletter/subscribers", async (req, res): Promise<void> => {
  await requireAdmin(req, database);
  const parsed = ListAdminNewsletterSubscribersQueryParams.safeParse(req.query);
  if (!parsed.success) throw new HttpError(400, "INVALID_NEWSLETTER_QUERY", "The subscriber search options are invalid.");
  const { search, status, page, pageSize } = parsed.data;
  const filters = [ne(newsletterSubscribers.status, "removed")];
  if (status !== "all") filters.push(eq(newsletterSubscribers.status, status));
  if (search?.trim()) filters.push(ilike(newsletterSubscribers.email, `%${escapeLike(search)}%`));
  const where = filters.length ? and(...filters) : undefined;
  const [totalRow] = await database.select({ total: count() }).from(newsletterSubscribers).where(where);
  const rows = await database.select().from(newsletterSubscribers).where(where)
    .orderBy(desc(newsletterSubscribers.createdAt))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  const deliveries = await latestDeliveryBySubscriber(rows.map((row) => row.id), database);
  const statusRows = await database.select({
    status: newsletterSubscribers.status,
    total: count(),
  }).from(newsletterSubscribers).groupBy(newsletterSubscribers.status);
  const counts = new Map(statusRows.map((row) => [row.status, Number(row.total)]));
  res.json(ListAdminNewsletterSubscribersResponse.parse({
    items: rows.map((row) => subscriberView(row, deliveries.get(row.id))),
    total: Number(totalRow?.total ?? 0),
    page,
    pageSize,
    activeCount: counts.get("active") ?? 0,
    pendingCount: counts.get("pending") ?? 0,
    deactivatedCount: counts.get("deactivated") ?? 0,
    unsubscribedCount: counts.get("unsubscribed") ?? 0,
  }));
});

router.patch("/admin/newsletter/subscribers/:subscriberId", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req, database);
  const params = UpdateAdminNewsletterSubscriberParams.safeParse(req.params);
  const body = UpdateAdminNewsletterSubscriberBody.safeParse(req.body);
  if (!params.success || !body.success) throw new HttpError(400, "INVALID_NEWSLETTER_UPDATE", "Choose a valid subscriber status.");
  const secret = newsletterSecret();
  const now = new Date();
  const updated = await database.transaction(async (tx) => {
    const [subscriber] = await tx.select().from(newsletterSubscribers)
      .where(eq(newsletterSubscribers.id, params.data.subscriberId))
      .for("update")
      .limit(1);
    if (!subscriber) throw new HttpError(404, "NEWSLETTER_SUBSCRIBER_NOT_FOUND", "Subscriber not found.");
    if (body.data.status === "active") {
      if (subscriber.status === "active" && subscriber.confirmedAt) return subscriber;
      if (
        subscriber.status !== "deactivated"
        || !subscriber.confirmedAt
        || subscriber.unsubscribedAt
      ) {
        throw new HttpError(409, "NEWSLETTER_CONSENT_REQUIRED", "This address must be confirmed again by its owner before it can be activated.");
      }
      const emailHash = newsletterEmailHash(secret, subscriber.canonicalEmail);
      const [suppression] = await tx.select({ id: newsletterSuppressions.id }).from(newsletterSuppressions)
        .where(eq(newsletterSuppressions.canonicalEmailHash, emailHash))
        .limit(1);
      if (suppression) throw new HttpError(409, "NEWSLETTER_CONSENT_REQUIRED", "A later unsubscribe requires fresh consent from the address owner.");
    } else if (subscriber.status === "unsubscribed" || subscriber.unsubscribedAt) {
      throw new HttpError(409, "NEWSLETTER_UNSUBSCRIBED", "An unsubscribe cannot be overridden by Admin. The address owner must subscribe and confirm again.");
    } else if (subscriber.status === "removed") {
      throw new HttpError(409, "NEWSLETTER_SUBSCRIBER_REMOVED", "This subscriber has been removed.");
    }

    const [saved] = await tx.update(newsletterSubscribers).set({
      status: body.data.status,
      confirmationExpiresAt: body.data.status === "deactivated" ? null : subscriber.confirmationExpiresAt,
      updatedAt: now,
    }).where(eq(newsletterSubscribers.id, subscriber.id)).returning();
    if (!saved) throw new HttpError(500, "NEWSLETTER_UPDATE_FAILED", "Subscriber status could not be updated.");
    await recordSubscriptionEvent(tx, {
      subscriberId: subscriber.id,
      email: subscriber.email,
      canonicalEmailHash: newsletterEmailHash(secret, subscriber.canonicalEmail),
      action: body.data.status === "active" ? "admin_activated" : "admin_deactivated",
      actorUserId: admin.clerkUserId,
      createdAt: now,
    });
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: `newsletter_subscriber_${body.data.status}`,
      targetId: subscriber.id,
    });
    return saved;
  });
  const [delivery] = await database.select().from(newsletterDeliveryJobs)
    .where(eq(newsletterDeliveryJobs.subscriberId, updated.id))
    .orderBy(desc(newsletterDeliveryJobs.confirmationVersion), desc(newsletterDeliveryJobs.createdAt))
    .limit(1);
  res.json(UpdateAdminNewsletterSubscriberResponse.parse(subscriberView(updated, delivery)));
});

router.delete("/admin/newsletter/subscribers/:subscriberId", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req, database);
  const params = RemoveAdminNewsletterSubscriberParams.safeParse(req.params);
  if (!params.success) throw new HttpError(400, "INVALID_NEWSLETTER_SUBSCRIBER", "This subscriber identifier is invalid.");
  const secret = newsletterSecret();
  const now = new Date();
  await database.transaction(async (tx) => {
    const [subscriber] = await tx.select().from(newsletterSubscribers)
      .where(eq(newsletterSubscribers.id, params.data.subscriberId))
      .for("update")
      .limit(1);
    if (!subscriber) throw new HttpError(404, "NEWSLETTER_SUBSCRIBER_NOT_FOUND", "Subscriber not found.");
    const emailHash = newsletterEmailHash(secret, subscriber.canonicalEmail);
    await insertSuppression(tx, emailHash, "admin_removed", now);
    await tx.update(appUsers).set({
      marketingSubscribed: false,
      marketingSubscribedAt: null,
      updatedAt: now,
    }).where(eq(appUsers.normalizedEmail, subscriber.canonicalEmail));
    await recordSubscriptionEvent(tx, {
      subscriberId: subscriber.id,
      email: subscriber.email,
      canonicalEmailHash: emailHash,
      action: "admin_removed",
      actorUserId: admin.clerkUserId,
      createdAt: now,
    });
    await tx.update(newsletterSubscribers).set({
      status: "removed",
      unsubscribedAt: now,
      confirmationExpiresAt: null,
      updatedAt: now,
    }).where(eq(newsletterSubscribers.id, subscriber.id));
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: "newsletter_subscriber_removed",
      targetId: subscriber.id,
    });
  });
  res.json(RemoveAdminNewsletterSubscriberResponse.parse({ removed: true }));
});

router.get("/admin/newsletter/unsubscribes", async (req, res): Promise<void> => {
  await requireAdmin(req, database);
  const parsed = ListAdminNewsletterUnsubscribesQueryParams.safeParse(req.query);
  if (!parsed.success) throw new HttpError(400, "INVALID_NEWSLETTER_QUERY", "The unsubscribe search options are invalid.");
  const { search, page, pageSize } = parsed.data;
  const filters = [eq(newsletterSubscriptionEvents.action, "unsubscribed")];
  if (search?.trim()) filters.push(ilike(newsletterSubscriptionEvents.email, `%${escapeLike(search)}%`));
  const where = and(...filters);
  const [totalRow] = await database.select({ total: count() }).from(newsletterSubscriptionEvents).where(where);
  const rows = await database.select().from(newsletterSubscriptionEvents).where(where)
    .orderBy(desc(newsletterSubscriptionEvents.createdAt))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  res.json(ListAdminNewsletterUnsubscribesResponse.parse({
    items: rows.map((row) => ({ id: row.id, email: row.email, createdAt: row.createdAt.toISOString() })),
    total: Number(totalRow?.total ?? 0),
    page,
    pageSize,
  }));
});

router.get("/admin/newsletter/export", async (req, res): Promise<void> => {
  await requireAdmin(req, database);
  const parsed = ExportAdminNewsletterSubscribersQueryParams.safeParse(req.query);
  if (!parsed.success) throw new HttpError(400, "INVALID_NEWSLETTER_EXPORT", "The export filters are invalid.");
  const filters = [ne(newsletterSubscribers.status, "removed")];
  if (parsed.data.status !== "all") filters.push(eq(newsletterSubscribers.status, parsed.data.status));
  if (parsed.data.search?.trim()) filters.push(ilike(newsletterSubscribers.email, `%${escapeLike(parsed.data.search)}%`));
  const rows = await database.select().from(newsletterSubscribers)
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(desc(newsletterSubscribers.createdAt));
  const deliveries = await latestDeliveryBySubscriber(rows.map((row) => row.id), database);
  res.json(ExportAdminNewsletterSubscribersResponse.parse({
    items: rows.map((row) => subscriberView(row, deliveries.get(row.id))),
    exportedAt: new Date().toISOString(),
  }));
});

return router;
}

export default createNewsletterRouter();
