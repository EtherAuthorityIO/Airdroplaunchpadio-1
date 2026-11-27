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
} from "@workspace/db";
import { requireAdmin } from "../lib/authz";
import { getResendStatus } from "../lib/resend";
import { HttpError } from "../middlewares/errors";

const router: IRouter = Router();
const ROUTINE_RETENTION_MS = 15 * 24 * 60 * 60 * 1000;

function emailSettingsView(settings?: typeof emailSettings.$inferSelect) {
  return {
    senderName: settings?.senderName ?? null,
    senderEmail: settings?.senderEmail ?? null,
    replyToEmail: settings?.replyToEmail ?? null,
    configured: !!settings?.senderName && !!settings?.senderEmail,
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
    createdAt: campaign.createdAt.toISOString(),
  };
}

router.get("/admin/email/status", async (req, res): Promise<void> => {
  await requireAdmin(req);
  const [settings] = await db.select().from(emailSettings).limit(1);
  res.json(GetAdminEmailStatusResponse.parse(await getResendStatus(settings)));
});

router.get("/admin/activity", async (req, res): Promise<void> => {
  await requireAdmin(req);
  const cutoff = new Date(Date.now() - ROUTINE_RETENTION_MS);
  const rows = await db.select({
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
  await requireAdmin(req);
  const [settings] = await db.select().from(emailSettings).limit(1);
  res.json(GetAdminEmailSettingsResponse.parse(emailSettingsView(settings)));
});

router.put("/admin/email/settings", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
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
  const updatedAt = new Date();
  const [settings] = await db.transaction(async (tx) => {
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
  await requireAdmin(req);
  const parsed = ListAdminEmailRecipientsQueryParams.safeParse(req.query);
  if (!parsed.success) throw new HttpError(400, "INVALID_RECIPIENT_QUERY", "The recipient search options are invalid.");
  const { search, audience, page, pageSize } = parsed.data;
  const filters = [
    isNotNull(appUsers.email),
    isNotNull(appUsers.emailVerifiedAt),
  ];
  if (audience === "subscribed") filters.push(eq(appUsers.marketingSubscribed, true));
  if (search?.trim()) {
    const escaped = search.trim().replace(/[\\%_]/g, (character) => `\\${character}`);
    filters.push(ilike(appUsers.email, `%${escaped}%`));
  }
  const where = and(...filters);
  const [totalRow] = await db.select({ total: count() }).from(appUsers).where(where);
  const users = await db.select().from(appUsers).where(where)
    .orderBy(desc(appUsers.createdAt))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  res.json(ListAdminEmailRecipientsResponse.parse({
    items: users.flatMap((user) => user.email && user.emailVerifiedAt ? [{
      clerkUserId: user.clerkUserId,
      email: user.email,
      emailVerifiedAt: user.emailVerifiedAt.toISOString(),
      registeredAt: user.createdAt.toISOString(),
      marketingSubscribed: user.marketingSubscribed,
    }] : []),
    page,
    pageSize,
    total: Number(totalRow?.total ?? 0),
  }));
});

router.get("/admin/email/campaigns", async (req, res): Promise<void> => {
  await requireAdmin(req);
  const cutoff = new Date(Date.now() - ROUTINE_RETENTION_MS);
  const campaigns = await db.select().from(emailCampaigns)
    .where(gte(emailCampaigns.createdAt, cutoff))
    .orderBy(desc(emailCampaigns.createdAt));
  res.json(ListAdminEmailCampaignsResponse.parse({ items: campaigns.map(campaignView) }));
});

router.post("/admin/email/campaigns", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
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

  const [settings] = await db.select().from(emailSettings).limit(1);
  if (!settings?.senderName || !settings.senderEmail) {
    throw new HttpError(409, "EMAIL_SENDER_NOT_CONFIGURED", "Set an email sender before creating a campaign.");
  }
  const provider = await getResendStatus(settings);
  if (!provider.senderVerified) {
    throw new HttpError(409, "EMAIL_SENDER_NOT_READY", provider.message);
  }

  const recipientFilters = [
    isNotNull(appUsers.email),
    isNotNull(appUsers.emailVerifiedAt),
    eq(appUsers.status, "active"),
  ];
  if (parsed.data.audience === "subscribed") recipientFilters.push(eq(appUsers.marketingSubscribed, true));
  const recipients = await db.select({
    clerkUserId: appUsers.clerkUserId,
    email: appUsers.email,
  }).from(appUsers).where(and(...recipientFilters)).orderBy(appUsers.createdAt);
  if (recipients.length === 0) {
    throw new HttpError(400, "EMAIL_AUDIENCE_EMPTY", "No verified users match this audience.");
  }

  const campaign = await db.transaction(async (tx) => {
    const [created] = await tx.insert(emailCampaigns).values({
      createdBy: admin.clerkUserId,
      subject,
      body,
      category: parsed.data.category,
      audience: parsed.data.audience,
      status: "queued",
      recipientCount: recipients.length,
    }).returning();
    if (!created) throw new HttpError(500, "EMAIL_CAMPAIGN_UNAVAILABLE", "The campaign could not be queued.");

    for (let offset = 0; offset < recipients.length; offset += 500) {
      const batch = recipients.slice(offset, offset + 500).flatMap((recipient) =>
        recipient.email ? [{
          campaignId: created.id,
          clerkUserId: recipient.clerkUserId,
          email: recipient.email,
        }] : [],
      );
      if (batch.length === 0) continue;
      await tx.insert(emailCampaignRecipients).values(batch);
      await tx.insert(inAppNotifications).values(batch.map((recipient) => ({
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
  const admin = await requireAdmin(req);
  const parsed = RetryAdminEmailCampaignParams.safeParse(req.params);
  if (!parsed.success) throw new HttpError(404, "EMAIL_CAMPAIGN_NOT_FOUND", "Campaign not found.");
  const campaign = await db.transaction(async (tx) => {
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

export default router;
