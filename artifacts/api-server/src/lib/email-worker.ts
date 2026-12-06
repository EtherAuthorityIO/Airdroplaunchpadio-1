import { and, count, eq, gte, inArray, lt, lte, or, sql } from "drizzle-orm";
import {
  adminActivity,
  appUsers,
  db,
  emailCampaignRecipients,
  emailCampaigns,
  emailSettings,
  newsletterDeliveryJobs,
  newsletterSubscribers,
  newsletterSubscriptionEvents,
  newsletterSuppressions,
  signupEmailOtpChallenges,
  signupEmailOtpRateEvents,
} from "@workspace/db";
import { logger } from "./logger";
import { EmailDeliveryError, sendAdminEmail, sendNewsletterConfirmationEmail } from "./email-delivery";
import { normalizeEmailAddress } from "./email-address";
import {
  newsletterCapability,
  newsletterConfirmationUrl,
  newsletterEmailHash,
  newsletterSecret,
  newsletterUnsubscribeUrl,
} from "./newsletter-security";

const ROUTINE_RETENTION_MS = 15 * 24 * 60 * 60 * 1000;
const RETRY_WINDOW_MS = 24 * 60 * 60 * 1000;
// SMTP has no batch idempotency API. Persist each acceptance before handling another recipient.
const BATCH_SIZE = 1;
const TICK_MS = 1_000;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

let running = false;
let nextTick: NodeJS.Timeout | undefined;
let lastCleanupAt = 0;

export function startEmailWorker(): () => void {
  let stopped = false;
  const schedule = () => {
    if (stopped) return;
    nextTick = setTimeout(async () => {
      if (!running) {
        running = true;
        try {
          await processEmailQueue();
          if (Date.now() - lastCleanupAt > CLEANUP_INTERVAL_MS) {
            await cleanExpiredRecords();
            lastCleanupAt = Date.now();
          }
        } catch {
          logger.error("Email delivery worker encountered an internal error");
        } finally {
          running = false;
        }
      }
      schedule();
    }, TICK_MS);
    nextTick.unref();
  };
  schedule();
  return () => {
    stopped = true;
    if (nextTick) clearTimeout(nextTick);
  };
}

async function processEmailQueue(): Promise<void> {
  if (await processNewsletterConfirmationQueue()) return;

  const cutoff = new Date(Date.now() - ROUTINE_RETENTION_MS);
  const [campaign] = await db.select().from(emailCampaigns)
    .where(and(
      or(eq(emailCampaigns.status, "queued"), eq(emailCampaigns.status, "sending")),
      gte(emailCampaigns.createdAt, cutoff),
    ))
    .orderBy(emailCampaigns.createdAt)
    .limit(1);
  if (!campaign) return;

  const recipients = await db.select().from(emailCampaignRecipients)
    .where(and(
      eq(emailCampaignRecipients.campaignId, campaign.id),
      eq(emailCampaignRecipients.status, "queued"),
    ))
    .orderBy(emailCampaignRecipients.createdAt)
    .limit(BATCH_SIZE);

  if (recipients.length === 0) {
    await updateCampaignTotals(campaign.id);
    return;
  }

  if (campaign.status === "queued") {
    const [updated] = await db.update(emailCampaigns)
      .set({ status: "sending", updatedAt: new Date() })
      .where(eq(emailCampaigns.id, campaign.id))
      .returning();
    if (!updated) return;
  }

  const ids = recipients.map((recipient) => recipient.id);
  await db.update(emailCampaignRecipients)
    .set({ attempts: sql`${emailCampaignRecipients.attempts} + 1`, updatedAt: new Date() })
    .where(inArray(emailCampaignRecipients.id, ids));

  const recipient = recipients[0];
  if (!recipient) return;

  if (campaign.audience === "subscribed" && !await hasCurrentMarketingConsent(recipient)) {
    await db.update(emailCampaignRecipients).set({
      status: "suppressed",
      lastError: "consent_revoked",
      updatedAt: new Date(),
    }).where(eq(emailCampaignRecipients.id, recipient.id));
    await updateCampaignTotals(campaign.id);
    return;
  }
  if (campaign.audience === "subscribed" && !campaign.publicOrigin) {
    await db.update(emailCampaignRecipients).set({
      status: "failed",
      lastError: "unsubscribe_origin_unavailable",
      updatedAt: new Date(),
    }).where(eq(emailCampaignRecipients.id, recipient.id));
    await updateCampaignTotals(campaign.id);
    return;
  }

  const [settings] = await db.select().from(emailSettings).limit(1);
  try {
    let unsubscribeUrl: string | undefined;
    if (campaign.audience === "subscribed") {
      const secret = newsletterSecret();
      const subjectType = recipient.newsletterSubscriberId ? "subscriber" : "account";
      const subjectId = recipient.newsletterSubscriberId ?? recipient.clerkUserId;
      if (!subjectId) throw new Error("Newsletter recipient identity is missing.");
      const token = newsletterCapability(secret, "unsubscribe", `${subjectType}:${subjectId}`);
      unsubscribeUrl = newsletterUnsubscribeUrl(campaign.publicOrigin!, subjectType, subjectId, token);
    }
    const providerResult = await sendAdminEmail(settings, recipient.email, campaign.subject, campaign.body, { unsubscribeUrl });
    await db.update(emailCampaignRecipients).set({
      status: "sent",
      providerMessageId: providerResult.id,
      lastError: null,
      sentAt: new Date(),
      updatedAt: new Date(),
    }).where(eq(emailCampaignRecipients.id, recipient.id));
  } catch (error) {
    const errorCategory = typeof error === "object" && error !== null && "category" in error
      ? String(error.category)
      : "delivery_failed";
    await db.update(emailCampaignRecipients).set({
      status: "failed",
      lastError: errorCategory,
      updatedAt: new Date(),
    }).where(inArray(emailCampaignRecipients.id, ids));
    logger.warn({ campaignId: campaign.id, recipients: recipients.length, errorCategory }, "Email batch delivery failed");
  }
  await updateCampaignTotals(campaign.id);
}

export async function hasCurrentMarketingConsent(
  recipient: typeof emailCampaignRecipients.$inferSelect,
  database: typeof db = db,
): Promise<boolean> {
  const secret = newsletterSecret();
  const canonicalEmail = normalizeEmailAddress(recipient.email);
  const emailHash = newsletterEmailHash(secret, canonicalEmail);
  const [suppression] = await database.select({ id: newsletterSuppressions.id })
    .from(newsletterSuppressions)
    .where(eq(newsletterSuppressions.canonicalEmailHash, emailHash))
    .limit(1);
  if (suppression) return false;

  let accountEligible = false;
  if (recipient.clerkUserId) {
    const [account] = await database.select().from(appUsers)
      .where(eq(appUsers.clerkUserId, recipient.clerkUserId))
      .limit(1);
    accountEligible = Boolean(
      account?.status === "active"
      && account.emailVerifiedAt
      && account.marketingSubscribed
      && account.email
      && normalizeEmailAddress(account.email) === canonicalEmail,
    );
  }

  let newsletterEligible = false;
  if (recipient.newsletterSubscriberId) {
    const [subscriber] = await database.select().from(newsletterSubscribers)
      .where(eq(newsletterSubscribers.id, recipient.newsletterSubscriberId))
      .limit(1);
    newsletterEligible = Boolean(
      subscriber?.status === "active"
      && subscriber.confirmedAt
      && subscriber.canonicalEmail === canonicalEmail,
    );
  }
  return accountEligible || newsletterEligible;
}

async function processNewsletterConfirmationQueue(): Promise<boolean> {
  const now = new Date();
  const staleSendingBefore = new Date(now.getTime() - 5 * 60 * 1000);
  await db.update(newsletterDeliveryJobs).set({
    status: "failed",
    lastError: "delivery_outcome_unknown",
    updatedAt: now,
  }).where(and(
    eq(newsletterDeliveryJobs.status, "sending"),
    lt(newsletterDeliveryJobs.updatedAt, staleSendingBefore),
  ));

  const job = await db.transaction(async (tx) => {
    const [candidate] = await tx.select().from(newsletterDeliveryJobs)
      .where(and(
        eq(newsletterDeliveryJobs.status, "queued"),
        lte(newsletterDeliveryJobs.nextAttemptAt, now),
      ))
      .orderBy(newsletterDeliveryJobs.createdAt)
      .for("update", { skipLocked: true })
      .limit(1);
    if (!candidate) return null;
    const [claimed] = await tx.update(newsletterDeliveryJobs).set({
      status: "sending",
      attempts: sql`${newsletterDeliveryJobs.attempts} + 1`,
      updatedAt: now,
    }).where(eq(newsletterDeliveryJobs.id, candidate.id)).returning();
    return claimed ?? null;
  });
  if (!job) return false;

  const [subscriber] = await db.select().from(newsletterSubscribers)
    .where(eq(newsletterSubscribers.id, job.subscriberId))
    .limit(1);
  if (
    !subscriber
    || subscriber.status !== "pending"
    || subscriber.confirmationVersion !== job.confirmationVersion
    || !subscriber.confirmationExpiresAt
    || subscriber.confirmationExpiresAt <= now
  ) {
    await db.update(newsletterDeliveryJobs).set({
      status: "failed",
      lastError: "confirmation_request_superseded",
      updatedAt: new Date(),
    }).where(eq(newsletterDeliveryJobs.id, job.id));
    return true;
  }

  try {
    const secret = newsletterSecret();
    const token = newsletterCapability(secret, "confirmation", subscriber.id, subscriber.confirmationVersion);
    const confirmationUrl = newsletterConfirmationUrl(job.publicOrigin, subscriber.id, subscriber.confirmationVersion, token);
    const [settings] = await db.select().from(emailSettings).limit(1);
    const result = await sendNewsletterConfirmationEmail(settings, subscriber.email, confirmationUrl);
    await db.update(newsletterDeliveryJobs).set({
      status: "accepted",
      providerMessageId: result.id,
      lastError: null,
      acceptedAt: new Date(),
      updatedAt: new Date(),
    }).where(eq(newsletterDeliveryJobs.id, job.id));
  } catch (error) {
    const errorCategory = error instanceof EmailDeliveryError
      ? error.category
      : error instanceof Error && error.name === "HttpError"
        ? "newsletter_security_unavailable"
        : "delivery_failed";
    const canRetry = errorCategory === "unavailable" && job.attempts < 3
      && (!subscriber.confirmationExpiresAt || subscriber.confirmationExpiresAt > now);
    await db.update(newsletterDeliveryJobs).set({
      status: canRetry ? "queued" : "failed",
      nextAttemptAt: canRetry ? new Date(now.getTime() + job.attempts * 60_000) : job.nextAttemptAt,
      lastError: errorCategory,
      updatedAt: new Date(),
    }).where(eq(newsletterDeliveryJobs.id, job.id));
    logger.warn({ jobId: job.id, errorCategory, retryQueued: canRetry }, "Newsletter confirmation email was not accepted");
  }
  return true;
}

async function updateCampaignTotals(campaignId: string): Promise<void> {
  const [sent] = await db.select({ total: count() }).from(emailCampaignRecipients)
    .where(and(
      eq(emailCampaignRecipients.campaignId, campaignId),
      eq(emailCampaignRecipients.status, "sent"),
    ));
  const [failed] = await db.select({ total: count() }).from(emailCampaignRecipients)
    .where(and(
      eq(emailCampaignRecipients.campaignId, campaignId),
      eq(emailCampaignRecipients.status, "failed"),
    ));
  const [suppressed] = await db.select({ total: count() }).from(emailCampaignRecipients)
    .where(and(
      eq(emailCampaignRecipients.campaignId, campaignId),
      eq(emailCampaignRecipients.status, "suppressed"),
    ));
  const [queued] = await db.select({ total: count() }).from(emailCampaignRecipients)
    .where(and(
      eq(emailCampaignRecipients.campaignId, campaignId),
      eq(emailCampaignRecipients.status, "queued"),
    ));
  const sentCount = Number(sent?.total ?? 0);
  const failedCount = Number(failed?.total ?? 0);
  const suppressedCount = Number(suppressed?.total ?? 0);
  const queuedCount = Number(queued?.total ?? 0);
  const status = queuedCount > 0
    ? "sending"
    : failedCount === 0
      ? "sent"
      : sentCount > 0
        ? "partial"
        : "failed";
  await db.update(emailCampaigns).set({
    sentCount,
    failedCount,
    suppressedCount,
    status,
    updatedAt: new Date(),
  }).where(eq(emailCampaigns.id, campaignId));
}

async function cleanExpiredRecords(): Promise<void> {
  const now = Date.now();
  const logCutoff = new Date(now - ROUTINE_RETENTION_MS);
  const rateLimitCutoff = new Date(now - RETRY_WINDOW_MS);
  const expiredOtpCutoff = new Date(now - 24 * 60 * 60 * 1000);
  await db.delete(adminActivity).where(lt(adminActivity.createdAt, logCutoff));
  await db.delete(emailCampaigns).where(lt(emailCampaigns.createdAt, logCutoff));
  await db.delete(signupEmailOtpRateEvents).where(lt(signupEmailOtpRateEvents.createdAt, rateLimitCutoff));
  await db.delete(signupEmailOtpChallenges).where(lt(signupEmailOtpChallenges.expiresAt, expiredOtpCutoff));
}
