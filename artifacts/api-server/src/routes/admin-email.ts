import { Router, type IRouter } from "express";
import { and, count, desc, eq, gte, ilike, isNotNull } from "drizzle-orm";
import {
  CreateAdminEmailCampaignBody,
  CreateAdminEmailCampaignResponse,
  GetAdminEmailSettingsResponse,
  GetAdminEmailStatusResponse,
  ListAdminActivityResponse,
  ListAdminEmailCampaignsResponse,
  ListAdminEmailRecipientsQueryParams,
  ListAdminEmailRecipientsResponse,
  RetryAdminEmailCampaignParams,
  RetryAdminEmailCampaignResponse,
  UpdateAdminEmailSettingsBody,
  UpdateAdminEmailSettingsResponse,
} from "@workspace/api-zod";
import {
  adminActivity,
  appUsers,
  db,
  emailCampaignRecipients,
  emailCampaigns,
  emailSettings,
  inAppNotifications,
  newsletterSubscribers,
} from "@workspace/db";
import { requireAdmin } from "../lib/authz";
import { getEmailProviderStatus, getEmailSender } from "../lib/email-delivery";
import { normalizeEmailAddress } from "../lib/email-address";
import { trustedEmailOrigin } from "../lib/newsletter-security";
import { HttpError } from "../middlewares/errors";

const ROUTINE_RETENTION_MS = 15 * 24 * 60 * 60 * 1000;
type EmailAudience = "all_registered" | "subscribed";
type EmailRecipient = {
  clerkUserId: string | null;
  newsletterSubscriberId: string | null;
  source: "account" | "newsletter";
  email: string;
  emailVerifiedAt: Date | null;
  registeredAt: Date | null;
  marketingSubscribed: boolean;
  canonicalEmail: string;
};

function escapedLike(value: string): string {
  return value.trim().replace(/[\\%_]/g, (character) => `\\${character}`);
}

async function resolveEmailRecipients(
  database: typeof db,
  audience: EmailAudience,
  search?: string,
): Promise<EmailRecipient[]> {
  const accountsFilters = [
    eq(appUsers.status, "active"),
    isNotNull(appUsers.email),
    isNotNull(appUsers.emailVerifiedAt),
  ];
  const escapedSearch = search?.trim() ? escapedLike(search) : undefined;
  if (audience === "subscribed") accountsFilters.push(eq(appUsers.marketingSubscribed, true));
  if (escapedSearch) accountsFilters.push(ilike(appUsers.email, `%${escapedSearch}%`));

  const accounts = await database.select({
    clerkUserId: appUsers.clerkUserId,
    email: appUsers.email,
    emailVerifiedAt: appUsers.emailVerifiedAt,
    registeredAt: appUsers.createdAt,
    marketingSubscribed: appUsers.marketingSubscribed,
  }).from(appUsers).where(and(...accountsFilters)).orderBy(desc(appUsers.createdAt));
  const recipients = new Map<string, EmailRecipient>();
  for (const account of accounts) {
    if (!account.email || !account.emailVerifiedAt) continue;
    const canonicalEmail = normalizeEmailAddress(account.email);
    if (!recipients.has(canonicalEmail)) {
      recipients.set(canonicalEmail, {
        clerkUserId: account.clerkUserId,
        newsletterSubscriberId: null,
        source: "account",
        email: account.email,
        emailVerifiedAt: account.emailVerifiedAt,
        registeredAt: account.registeredAt,
        marketingSubscribed: account.marketingSubscribed,
        canonicalEmail,
      });
    }
  }

  if (audience === "subscribed") {
    const subscriberFilters = [
      eq(newsletterSubscribers.status, "active"),
      isNotNull(newsletterSubscribers.confirmedAt),
    ];
    if (escapedSearch) subscriberFilters.push(ilike(newsletterSubscribers.email, `%${escapedSearch}%`));
    const subscribers = await database.select().from(newsletterSubscribers)
      .where(and(...subscriberFilters))
      .orderBy(desc(newsletterSubscribers.confirmedAt));
    for (const subscriber of subscribers) {
      const canonicalEmail = subscriber.canonicalEmail || normalizeEmailAddress(subscriber.email);
      const existing = recipients.get(canonicalEmail);
      if (existing) {
        existing.newsletterSubscriberId = subscriber.id;
        existing.marketingSubscribed = true;
      } else {
        recipients.set(canonicalEmail, {
          clerkUserId: null,
          newsletterSubscriberId: subscriber.id,
          source: "newsletter",
          email: subscriber.email,
          emailVerifiedAt: subscriber.confirmedAt,
          registeredAt: null,
          marketingSubscribed: true,
          canonicalEmail,
        });
      }
    }
  }
  return [...recipients.values()];
}

function recipientView(recipient: EmailRecipient) {
  const { canonicalEmail: _canonicalEmail, ...visible } = recipient;
  return {
    ...visible,
    emailVerifiedAt: visible.emailVerifiedAt?.toISOString() ?? null,
    registeredAt: visible.registeredAt?.toISOString() ?? null,
  };
}

function emailSettingsView(settings?: typeof emailSettings.$inferSelect) {
  const sender = getEmailSender(settings);
  return {
    ...sender,
    configured: !!sender.senderName && !!sender.senderEmail,
  };
}

function campaignView(campaign: typeof emailCampaigns.$inferSelect) {
  return {
    id: campaign.id,
    subject: campaign.subject,
    category: campaign.category,
    audience: campaign.audience,
    status: campaign.status,
    recipientCount: campaign.recipientCount,
    sentCount: campaign.sentCount,
    failedCount: campaign.failedCount,
    suppressedCount: campaign.suppressedCount,
    createdAt: campaign.createdAt.toISOString(),
  };
}

export function createAdminEmailRouter(
  database: typeof db = db,
  providerStatus: typeof getEmailProviderStatus = getEmailProviderStatus,
): IRouter {
const router: IRouter = Router();

router.get("/admin/email/status", async (req, res): Promise<void> => {
  await requireAdmin(req, database);
  const [settings] = await database.select().from(emailSettings).limit(1);
  res.json(GetAdminEmailStatusResponse.parse(await providerStatus(settings)));
});

router.get("/admin/activity", async (req, res): Promise<void> => {
  await requireAdmin(req, database);
  const cutoff = new Date(Date.now() - ROUTINE_RETENTION_MS);
  const rows = await database.select({
    id: adminActivity.id,
    actorEmail: appUsers.email,
    action: adminActivity.action,
    targetId: adminActivity.targetId,
    createdAt: adminActivity.createdAt,
  }).from(adminActivity)
    .leftJoin(appUsers, eq(adminActivity.actorUserId, appUsers.clerkUserId))
    .where(gte(adminActivity.createdAt, cutoff))
    .orderBy(desc(adminActivity.createdAt));
  res.json(ListAdminActivityResponse.parse({
    items: rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    })),
  }));
});

router.get("/admin/email/settings", async (req, res): Promise<void> => {
  await requireAdmin(req, database);
  const [settings] = await database.select().from(emailSettings).limit(1);
  res.json(GetAdminEmailSettingsResponse.parse(emailSettingsView(settings)));
});

router.put("/admin/email/settings", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req, database);
  const parsed = UpdateAdminEmailSettingsBody.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, "INVALID_EMAIL_SETTINGS", "Enter a valid sender name and email address.");
  }
  const senderName = parsed.data.senderName.trim();
  const senderEmail = parsed.data.senderEmail.trim().toLowerCase();
  const replyToEmail = parsed.data.replyToEmail?.trim().toLowerCase() ?? null;
  if (!senderName || /[\r\n]/.test(senderName)) {
    throw new HttpError(400, "INVALID_EMAIL_SETTINGS", "Enter a valid sender name and email address.");
  }
  if (senderEmail !== getEmailSender().senderEmail) {
    throw new HttpError(400, "INVALID_EMAIL_SETTINGS", "The sender address must match the authenticated SMTP mailbox configured in Secrets.");
  }
  const updatedAt = new Date();
  const [settings] = await database.transaction(async (tx) => {
    const [saved] = await tx.insert(emailSettings).values({
      id: "primary",
      senderName,
      senderEmail,
      replyToEmail,
      updatedBy: admin.clerkUserId,
      updatedAt,
    }).onConflictDoUpdate({
      target: emailSettings.id,
      set: { senderName, senderEmail, replyToEmail, updatedBy: admin.clerkUserId, updatedAt },
    }).returning();
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: "email_settings_updated",
      targetId: "primary",
    });
    return [saved];
  });
  res.json(UpdateAdminEmailSettingsResponse.parse(emailSettingsView(settings)));
});

router.get("/admin/email/recipients", async (req, res): Promise<void> => {
  await requireAdmin(req, database);
  const parsed = ListAdminEmailRecipientsQueryParams.safeParse(req.query);
  if (!parsed.success) throw new HttpError(400, "INVALID_RECIPIENT_QUERY", "The recipient search options are invalid.");
  const { search, audience, page, pageSize } = parsed.data;
  const recipients = await resolveEmailRecipients(database, audience, search);
  res.json(ListAdminEmailRecipientsResponse.parse({
    items: recipients.slice((page - 1) * pageSize, page * pageSize).map(recipientView),
    page,
    pageSize,
    total: recipients.length,
  }));
});

router.get("/admin/email/campaigns", async (req, res): Promise<void> => {
  await requireAdmin(req, database);
  const cutoff = new Date(Date.now() - ROUTINE_RETENTION_MS);
  const campaigns = await database.select().from(emailCampaigns)
    .where(gte(emailCampaigns.createdAt, cutoff))
    .orderBy(desc(emailCampaigns.createdAt));
  res.json(ListAdminEmailCampaignsResponse.parse({ items: campaigns.map(campaignView) }));
});

router.post("/admin/email/campaigns", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req, database);
  const parsed = CreateAdminEmailCampaignBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, "INVALID_EMAIL_CAMPAIGN", "Review the email subject, message, and audience.");
  const subject = parsed.data.subject.trim();
  const body = parsed.data.body.trim();
  if (!subject || !body || /[\r\n]/.test(subject)) {
    throw new HttpError(400, "INVALID_EMAIL_CAMPAIGN", "Review the email subject and message.");
  }
  if (parsed.data.category === "marketing" && parsed.data.audience !== "subscribed") {
    throw new HttpError(400, "MARKETING_REQUIRES_OPT_IN", "Marketing emails can only go to subscribed users.");
  }

  const [settings] = await database.select().from(emailSettings).limit(1);
  const provider = await providerStatus(settings);
  if (!provider.authenticated) {
    throw new HttpError(409, "EMAIL_SENDER_NOT_READY", provider.message);
  }

  const recipients = await resolveEmailRecipients(database, parsed.data.audience);
  if (recipients.length === 0) {
    throw new HttpError(400, "EMAIL_AUDIENCE_EMPTY", "No verified or confirmed addresses match this audience.");
  }

  const campaign = await database.transaction(async (tx) => {
    const publicOrigin = parsed.data.audience === "subscribed" ? trustedEmailOrigin(req) : null;
    const [created] = await tx.insert(emailCampaigns).values({
      createdBy: admin.clerkUserId,
      subject,
      body,
      category: parsed.data.category,
      audience: parsed.data.audience,
      status: "queued",
      publicOrigin,
      recipientCount: recipients.length,
    }).returning();
    if (!created) throw new HttpError(500, "EMAIL_CAMPAIGN_UNAVAILABLE", "The campaign could not be queued.");

    for (let offset = 0; offset < recipients.length; offset += 500) {
      const batch = recipients.slice(offset, offset + 500).flatMap((recipient) =>
        recipient.email ? [{
          campaignId: created.id,
          clerkUserId: recipient.clerkUserId,
          newsletterSubscriberId: recipient.newsletterSubscriberId,
          email: recipient.email,
        }] : [],
      );
      if (batch.length === 0) continue;
      await tx.insert(emailCampaignRecipients).values(batch);
      const accountNotifications = batch.filter((recipient): recipient is typeof recipient & { clerkUserId: string } => recipient.clerkUserId !== null);
      if (accountNotifications.length > 0) await tx.insert(inAppNotifications).values(accountNotifications.map((recipient) => ({
        clerkUserId: recipient.clerkUserId,
        campaignId: created.id,
        subject,
        body,
        kind: parsed.data.category,
      })));
    }
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: "email_campaign_queued",
      targetId: created.id,
    });
    return created;
  });
  res.status(202).json(CreateAdminEmailCampaignResponse.parse(campaignView(campaign)));
});

router.post("/admin/email/campaigns/:campaignId/retry", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req, database);
  const parsed = RetryAdminEmailCampaignParams.safeParse(req.params);
  if (!parsed.success) throw new HttpError(404, "EMAIL_CAMPAIGN_NOT_FOUND", "Campaign not found.");
  const campaign = await database.transaction(async (tx) => {
    const [existing] = await tx.select().from(emailCampaigns)
      .where(eq(emailCampaigns.id, parsed.data.campaignId))
      .for("update")
      .limit(1);
    if (!existing) throw new HttpError(404, "EMAIL_CAMPAIGN_NOT_FOUND", "Campaign not found.");

    const cutoff = new Date(Date.now() - ROUTINE_RETENTION_MS);
    if (existing.createdAt < cutoff) throw new HttpError(404, "EMAIL_CAMPAIGN_NOT_FOUND", "Campaign not found.");

    const [failureCount] = await tx.select({ total: count() }).from(emailCampaignRecipients)
      .where(and(
        eq(emailCampaignRecipients.campaignId, existing.id),
        eq(emailCampaignRecipients.status, "failed"),
      ));
    if (Number(failureCount?.total ?? 0) === 0) {
      throw new HttpError(409, "NO_FAILED_RECIPIENTS", "This campaign has no failed recipients to retry.");
    }
    await tx.update(emailCampaignRecipients)
      .set({ status: "queued", lastError: null, updatedAt: new Date() })
      .where(and(
        eq(emailCampaignRecipients.campaignId, existing.id),
        eq(emailCampaignRecipients.status, "failed"),
      ));
    const [updated] = await tx.update(emailCampaigns)
      .set({ status: "queued", failedCount: 0, updatedAt: new Date() })
      .where(eq(emailCampaigns.id, existing.id))
      .returning();
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: "email_campaign_retry_queued",
      targetId: existing.id,
    });
    return updated;
  });
  if (!campaign) throw new HttpError(500, "EMAIL_CAMPAIGN_UNAVAILABLE", "The campaign could not be retried.");
  res.json(RetryAdminEmailCampaignResponse.parse(campaignView(campaign)));
});

return router;
}

export default createAdminEmailRouter();
