import { createHash } from "node:crypto";
import { and, count, eq, gte, inArray, lt, or, sql } from "drizzle-orm";
import {
  adminActivity,
  db,
  emailCampaignRecipients,
  emailCampaigns,
  emailSettings,
  signupEmailOtpChallenges,
  signupEmailOtpRateEvents,
} from "@workspace/db";
import { logger } from "./logger";
import { sendResendBatch } from "./resend";

const ROUTINE_RETENTION_MS = 15 * 24 * 60 * 60 * 1000;
const RETRY_WINDOW_MS = 24 * 60 * 60 * 1000;
const BATCH_SIZE = 100;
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

  let sendingCampaign = campaign;
  if (campaign.status === "queued") {
    const [updated] = await db.update(emailCampaigns)
      .set({ status: "sending", updatedAt: new Date() })
      .where(eq(emailCampaigns.id, campaign.id))
      .returning();
    if (!updated) return;
    sendingCampaign = updated;
  }

  const ids = recipients.map((recipient) => recipient.id);
  await db.update(emailCampaignRecipients)
    .set({ attempts: sql`${emailCampaignRecipients.attempts} + 1`, updatedAt: new Date() })
    .where(inArray(emailCampaignRecipients.id, ids));

  const [settings] = await db.select().from(emailSettings).limit(1);
  try {
    if (!settings?.senderName || !settings.senderEmail) {
      throw new Error("sender_not_configured");
    }
    const fingerprint = createHash("sha256").update(ids.join(",")).digest("hex").slice(0, 24);
    const idempotencyKey = `drop-connect-${campaign.id}-${sendingCampaign.updatedAt.getTime()}-${fingerprint}`;
    const providerResults = await sendResendBatch(
      settings,
      recipients.map((recipient) => ({
        email: recipient.email,
        subject: campaign.subject,
        body: campaign.body,
      })),
      idempotencyKey,
    );
    await Promise.all(recipients.map((recipient, index) =>
      db.update(emailCampaignRecipients).set({
        status: "sent",
        providerMessageId: providerResults[index]?.id ?? null,
        lastError: null,
        sentAt: new Date(),
        updatedAt: new Date(),
      }).where(eq(emailCampaignRecipients.id, recipient.id)),
    ));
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
  const [queued] = await db.select({ total: count() }).from(emailCampaignRecipients)
    .where(and(
      eq(emailCampaignRecipients.campaignId, campaignId),
      eq(emailCampaignRecipients.status, "queued"),
    ));
  const sentCount = Number(sent?.total ?? 0);
  const failedCount = Number(failed?.total ?? 0);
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
