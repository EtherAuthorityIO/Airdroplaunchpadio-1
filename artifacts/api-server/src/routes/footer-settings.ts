import { Router, type IRouter } from "express";
import {
  GetAdminFooterSettingsResponse,
  GetPublicFooterSettingsResponse,
  UpdateAdminFooterSettingsBody,
  UpdateAdminFooterSettingsResponse,
} from "@workspace/api-zod";
import { adminActivity, db, footerSettings } from "@workspace/db";
import { requireAdmin } from "../lib/authz";
import {
  filterValidFooterSocialLinks,
  isValidFooterEmail,
  isValidFooterSocialUrl,
  isValidTelegramSupportUrl,
} from "../lib/footer-settings";
import { HttpError } from "../middlewares/errors";

const DEFAULT_FOOTER_TEXT = "Airdrop Launchpad · Campaigns are reviewed before appearing in discovery.";
function footerView(settings?: typeof footerSettings.$inferSelect) {
  const socialLinks = filterValidFooterSocialLinks(settings?.socialLinks);
  return {
    socialLinks,
    telegramSupportUrl: isValidTelegramSupportUrl(settings?.telegramSupportUrl)
      ? settings!.telegramSupportUrl
      : null,
    telegramChannelUrl: isValidTelegramSupportUrl(settings?.telegramChannelUrl)
      ? settings!.telegramChannelUrl
      : null,
    telegramGroupUrl: isValidTelegramSupportUrl(settings?.telegramGroupUrl)
      ? settings!.telegramGroupUrl
      : null,
    supportEmail: isValidFooterEmail(settings?.supportEmail) ? settings.supportEmail : null,
    footerText: settings?.footerText?.trim().replaceAll("Drop Connect", "Airdrop Launchpad") || DEFAULT_FOOTER_TEXT,
  };
}

export function createFooterSettingsRouter(database: typeof db = db): IRouter {
  const router: IRouter = Router();
  router.get("/site/footer-settings", async (_req, res): Promise<void> => {
    const [settings] = await database.select().from(footerSettings).limit(1);
    res.json(GetPublicFooterSettingsResponse.parse(footerView(settings)));
  });

  router.get("/admin/footer-settings", async (req, res): Promise<void> => {
    await requireAdmin(req, database);
    const [settings] = await database.select().from(footerSettings).limit(1);
    res.json(GetAdminFooterSettingsResponse.parse(footerView(settings)));
  });

  router.put("/admin/footer-settings", async (req, res): Promise<void> => {
    const admin = await requireAdmin(req, database);
    const parsed = UpdateAdminFooterSettingsBody.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, "INVALID_FOOTER_SETTINGS", "Review the footer text, social links, and support details.");
    const seen = new Set<string>();
    for (const link of parsed.data.socialLinks) {
      if (seen.has(link.platform) || !isValidFooterSocialUrl(link.platform, link.url)) {
        throw new HttpError(400, "INVALID_FOOTER_SOCIAL_LINK", "Each social platform needs one secure URL on its official domain.");
      }
      seen.add(link.platform);
    }
    const telegramSupportUrl = parsed.data.telegramSupportUrl?.trim() || null;
    if (telegramSupportUrl && !isValidTelegramSupportUrl(telegramSupportUrl)) {
      throw new HttpError(400, "INVALID_TELEGRAM_SUPPORT_URL", "Telegram support must use an https link from t.me or telegram.me.");
    }
    const telegramChannelUrl = parsed.data.telegramChannelUrl?.trim() || null;
    if (telegramChannelUrl && !isValidTelegramSupportUrl(telegramChannelUrl)) {
      throw new HttpError(400, "INVALID_TELEGRAM_CHANNEL_URL", "Telegram Channel must use an https link from t.me or telegram.me.");
    }
    const telegramGroupUrl = parsed.data.telegramGroupUrl?.trim() || null;
    if (telegramGroupUrl && !isValidTelegramSupportUrl(telegramGroupUrl)) {
      throw new HttpError(400, "INVALID_TELEGRAM_GROUP_URL", "Telegram Group must use an https link from t.me or telegram.me.");
    }
    const footerText = parsed.data.footerText.trim();
    if (!footerText) throw new HttpError(400, "INVALID_FOOTER_TEXT", "Enter footer information or restore the default text.");
    const socialLinks = parsed.data.socialLinks.map(({ platform, url }) => ({ platform, url: url.trim() }));
    const updatedAt = new Date();
    const settings = await database.transaction(async (tx) => {
      const [saved] = await tx.insert(footerSettings).values({
        id: "primary",
        socialLinks,
        telegramSupportUrl,
        telegramChannelUrl,
        telegramGroupUrl,
        supportEmail: parsed.data.supportEmail?.trim().toLowerCase() || null,
        footerText,
        updatedBy: admin.clerkUserId,
        updatedAt,
      }).onConflictDoUpdate({
        target: footerSettings.id,
        set: {
          socialLinks,
          telegramSupportUrl,
          telegramChannelUrl,
          telegramGroupUrl,
          supportEmail: parsed.data.supportEmail?.trim().toLowerCase() || null,
          footerText,
          updatedBy: admin.clerkUserId,
          updatedAt,
        },
      }).returning();
      await tx.insert(adminActivity).values({
        actorUserId: admin.clerkUserId,
        action: "footer_settings_updated",
        targetId: "primary",
      });
      return saved;
    });
    res.json(UpdateAdminFooterSettingsResponse.parse(footerView(settings)));
  });
  return router;
}

export default createFooterSettingsRouter();
