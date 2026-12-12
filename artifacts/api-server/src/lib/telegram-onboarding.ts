import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import type { Request } from "express";
import {
  appUsers,
  campaignTaskCompletions,
  db,
  officialCampaignSettings,
  projectCampaigns,
  referralLinks,
  telegramOnboardingAuditLogs,
  telegramOnboardingSettings,
  telegramVerificationTokens,
  userTelegramOnboarding,
  type AppUser,
  type TelegramOnboardingSettings,
  type UserTelegramOnboarding,
} from "@workspace/db";
import { HttpError } from "../middlewares/errors";
import { requireAccount } from "./authz";
import { publishedCampaignTasks } from "./campaign-tasks";
import { accrueReferralRewardsForTaskCompletion } from "./referral-rewards";
import {
  ensureReferralLink,
  normalizeTelegramHandle,
  normalizedTelegramHandleKey,
  recordTelegramHandleChange,
} from "./referral-profile";

export const TELEGRAM_ONBOARDING_SETTINGS_ID = "primary";
export const TELEGRAM_TOKEN_TTL_MS = 15 * 60 * 1000;
export const TELEGRAM_VERIFY_WINDOW_MS = 15 * 60 * 1000;
export const TELEGRAM_VERIFY_MAX_ATTEMPTS = 10;

export type OnboardingGateStatus = "required" | "completed" | "grandfathered" | "disabled";

export interface TelegramBotReadiness {
  botTokenConfigured: boolean;
  webhookSecretConfigured: boolean;
  webhookUrlConfigured: boolean;
  officialGroupConfigured: boolean;
  botUsernameConfigured: boolean;
  readyForLiveVerification: boolean;
}

export interface TelegramMembershipCheckResult {
  ok: boolean;
  isMember: boolean;
  status: string;
  errorMessage?: string;
  telegramUser?: {
    username: string | null;
    firstName: string | null;
    lastName: string | null;
  };
}

export type TelegramFetchFn = (
  input: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export function hashTelegramVerificationToken(rawToken: string): string {
  return createHash("sha256").update(`airdrop-launchpad:tg-verify:${rawToken}`).digest("hex");
}

export function generateTelegramVerificationToken(): { rawToken: string; tokenHash: string; tokenHint: string } {
  const rawToken = `v_${randomBytes(24).toString("base64url")}`;
  return {
    rawToken,
    tokenHash: hashTelegramVerificationToken(rawToken),
    tokenHint: rawToken.slice(-6),
  };
}

export function normalizeBotUsername(value: string): string {
  return value.trim().replace(/^@+/, "");
}

export function isValidTelegramGroupUrl(value: string): boolean {
  if (!value.trim()) return true;
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== "https:") return false;
    return !parsed.username
      && !parsed.password
      && (parsed.hostname === "t.me" || parsed.hostname === "telegram.me");
  } catch {
    return false;
  }
}

export function isValidTelegramWebhookUrl(value: string | undefined): value is string {
  if (!value?.trim()) return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "https:"
      && parsed.username === ""
      && parsed.password === ""
      && parsed.search === ""
      && parsed.hash === ""
      && parsed.pathname.replace(/\/+$/, "") === "/api/telegram/webhook";
  } catch {
    return false;
  }
}

export function normalizeTelegramUrlForMatch(value: string | null | undefined): string {
  if (!value) return "";
  try {
    const parsed = new URL(value.trim());
    return `${parsed.hostname.toLowerCase()}${parsed.pathname.replace(/\/+$/, "").toLowerCase()}`;
  } catch {
    return value.trim().toLowerCase().replace(/\/+$/, "");
  }
}

export function findMatchingOfficialTelegramGroupTask(
  tasks: readonly { id: string; type: string; url: string | null | undefined }[],
  officialGroupUrl: string,
) {
  const targetUrlNorm = normalizeTelegramUrlForMatch(officialGroupUrl);
  if (!targetUrlNorm) return null;
  return tasks.find((task) => (
    task.type === "telegram_group"
    && normalizeTelegramUrlForMatch(task.url) === targetUrlNorm
  )) ?? null;
}

export function getTelegramBotReadiness(settings: Pick<TelegramOnboardingSettings, "officialGroupUrl" | "officialGroupChatId" | "botUsername">): TelegramBotReadiness {
  const botTokenConfigured = Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim());
  const webhookSecretConfigured = Boolean(process.env.TELEGRAM_WEBHOOK_SECRET?.trim());
  const webhookUrlConfigured = isValidTelegramWebhookUrl(process.env.TELEGRAM_WEBHOOK_URL);
  const officialGroupConfigured = Boolean(settings.officialGroupUrl.trim() && settings.officialGroupChatId?.trim());
  const botUsernameConfigured = Boolean(normalizeBotUsername(settings.botUsername));
  return {
    botTokenConfigured,
    webhookSecretConfigured,
    webhookUrlConfigured,
    officialGroupConfigured,
    botUsernameConfigured,
    readyForLiveVerification: botTokenConfigured
      && webhookSecretConfigured
      && webhookUrlConfigured
      && officialGroupConfigured
      && botUsernameConfigured,
  };
}

export function evaluateOnboardingGate(
  account: Pick<AppUser, "role" | "createdAt">,
  settings: Pick<
    TelegramOnboardingSettings,
    | "onboardingEnabled"
    | "telegramVerificationRequired"
    | "accountConfirmationRequired"
    | "existingUserPolicy"
    | "existingUserCutoffAt"
    | "officialGroupUrl"
    | "officialGroupChatId"
    | "botUsername"
  > | null,
  state: Pick<UserTelegramOnboarding, "onboardingCompletedAt" | "grandfatheredAt"> | null,
  botReady = settings ? getTelegramBotReadiness(settings).readyForLiveVerification : false,
): OnboardingGateStatus {
  if (!settings || !settings.onboardingEnabled
    || (!settings.telegramVerificationRequired && !settings.accountConfirmationRequired)) return "disabled";
  if (state?.onboardingCompletedAt) return "completed";
  if (state?.grandfatheredAt) return "grandfathered";
  if (account.role === "admin" || account.role === "super_admin") return "grandfathered";
  if (
    settings.existingUserPolicy === "grandfathered"
    && account.createdAt.getTime() <= settings.existingUserCutoffAt.getTime()
  ) {
    return "grandfathered";
  }
  if (settings.telegramVerificationRequired && !botReady) return "disabled";
  return "required";
}

export async function getTelegramOnboardingSettings(
  database: typeof db = db,
): Promise<TelegramOnboardingSettings | null> {
  const [settings] = await database.select().from(telegramOnboardingSettings)
    .where(eq(telegramOnboardingSettings.id, TELEGRAM_ONBOARDING_SETTINGS_ID))
    .limit(1);
  return settings ?? null;
}

export async function requireTelegramOnboardingSettings(
  database: typeof db = db,
): Promise<TelegramOnboardingSettings> {
  const existing = await getTelegramOnboardingSettings(database);
  if (existing) return existing;
  const [created] = await database.insert(telegramOnboardingSettings)
    .values({ id: TELEGRAM_ONBOARDING_SETTINGS_ID })
    .onConflictDoNothing()
    .returning();
  if (created) return created;
  const fallback = await getTelegramOnboardingSettings(database);
  if (!fallback) {
    throw new HttpError(503, "TELEGRAM_ONBOARDING_UNAVAILABLE", "Telegram onboarding settings could not be loaded.");
  }
  return fallback;
}

export async function requireCompletedOnboarding(
  req: Request,
  database: typeof db = db,
): Promise<AppUser> {
  const account = await requireAccount(req, database);
  const settings = await requireTelegramOnboardingSettings(database);
  const [state] = await database.select().from(userTelegramOnboarding)
    .where(eq(userTelegramOnboarding.clerkUserId, account.clerkUserId))
    .limit(1);
  const gate = evaluateOnboardingGate(account, settings, state ?? null);
  if (gate === "required") {
    throw new HttpError(
      403,
      "TELEGRAM_ONBOARDING_REQUIRED",
      "Complete mandatory Telegram onboarding and confirm your account before accessing the User Dashboard.",
    );
  }
  return account;
}

export function isActiveTelegramMemberStatus(status: string, isMember?: boolean): boolean {
  if (status === "member" || status === "administrator" || status === "creator") return true;
  if (status === "restricted" && isMember === true) return true;
  return false;
}

export async function checkTelegramGroupMembership(
  botToken: string,
  chatId: string,
  telegramUserId: string,
  fetchImpl: TelegramFetchFn = fetch as unknown as TelegramFetchFn,
): Promise<TelegramMembershipCheckResult> {
  const numericUserId = Number(telegramUserId);
  if (!Number.isSafeInteger(numericUserId) || numericUserId <= 0) {
    return {
      ok: false,
      isMember: false,
      status: "error",
      errorMessage: "Telegram returned an invalid user ID. Start verification again.",
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetchImpl(
      `https://api.telegram.org/bot${encodeURIComponent(botToken)}/getChatMember`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, user_id: numericUserId }),
        signal: controller.signal,
      },
    );
    const payload = await response.json() as {
      ok?: boolean;
      description?: string;
      result?: {
        status?: string;
        is_member?: boolean;
        user?: {
          username?: string;
          first_name?: string;
          last_name?: string;
        };
      };
    };
    if (!response.ok || !payload.ok || !payload.result?.status) {
      return {
        ok: false,
        isMember: false,
        status: "error",
        errorMessage: payload.description || "Telegram Bot API could not verify group membership.",
      };
    }
    const status = String(payload.result.status);
    return {
      ok: true,
      isMember: isActiveTelegramMemberStatus(status, payload.result.is_member),
      status,
      ...(payload.result.user
        ? {
            telegramUser: {
              username: normalizeTelegramHandle(payload.result.user.username) || null,
              firstName: payload.result.user.first_name?.trim() || null,
              lastName: payload.result.user.last_name?.trim() || null,
            },
          }
        : {}),
    };
  } catch {
    return {
      ok: false,
      isMember: false,
      status: "error",
      errorMessage: "Could not reach Telegram Bot API to check group membership. Try again shortly.",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function sendTelegramBotReply(
  botToken: string,
  chatId: number | string,
  text: string,
  fetchImpl: TelegramFetchFn = fetch as unknown as TelegramFetchFn,
): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6_000);
  try {
    await fetchImpl(
      `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text }),
        signal: controller.signal,
      },
    );
  } catch {
    // Reply messages are best-effort; verification state is already persisted.
  } finally {
    clearTimeout(timer);
  }
}

export async function registerTelegramWebhook(
  botToken: string,
  webhookSecret: string,
  webhookUrl: string,
  fetchImpl: TelegramFetchFn = fetch as unknown as TelegramFetchFn,
): Promise<{ webhookUrl: string }> {
  if (!botToken.trim() || !webhookSecret.trim()) {
    throw new HttpError(503, "TELEGRAM_WEBHOOK_NOT_CONFIGURED", "Telegram bot credentials are not configured.");
  }
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(webhookSecret)) {
    throw new HttpError(503, "TELEGRAM_WEBHOOK_SECRET_INVALID", "Telegram webhook secret must use only letters, numbers, underscores, or hyphens.");
  }
  if (!isValidTelegramWebhookUrl(webhookUrl)) {
    throw new HttpError(503, "TELEGRAM_WEBHOOK_URL_INVALID", "Set TELEGRAM_WEBHOOK_URL to a public HTTPS URL ending in /api/telegram/webhook.");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetchImpl(
      `https://api.telegram.org/bot${encodeURIComponent(botToken)}/setWebhook`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          url: webhookUrl,
          secret_token: webhookSecret,
          allowed_updates: ["message"],
          drop_pending_updates: false,
        }),
        signal: controller.signal,
      },
    );
    const payload = await response.json() as {
      ok?: boolean;
      result?: boolean;
    };
    if (!response.ok || !payload.ok || payload.result !== true) {
      throw new HttpError(
        502,
        "TELEGRAM_WEBHOOK_REGISTRATION_FAILED",
        "Telegram rejected webhook registration. Check the public endpoint, bot token, and webhook secret configuration.",
      );
    }

    return { webhookUrl };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(
      502,
      "TELEGRAM_WEBHOOK_REGISTRATION_FAILED",
      "Could not reach Telegram to register the webhook. Check server connectivity and try again.",
    );
  } finally {
    clearTimeout(timer);
  }
}

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function autoVerifyOfficialTelegramTask(
  tx: DbTransaction,
  userClerkId: string,
  officialGroupUrl: string,
): Promise<{ verified: boolean; campaignId?: string; taskId?: string }> {
  const [officialSettings] = await tx.select({ campaignId: officialCampaignSettings.campaignId })
    .from(officialCampaignSettings)
    .where(eq(officialCampaignSettings.id, "primary"))
    .limit(1);
  if (!officialSettings?.campaignId) return { verified: false };

  const [campaign] = await tx.select().from(projectCampaigns)
    .where(and(
      eq(projectCampaigns.id, officialSettings.campaignId),
      eq(projectCampaigns.isOfficial, true),
      eq(projectCampaigns.isEnabled, true),
      eq(projectCampaigns.isLocked, false),
    ))
    .limit(1);
  if (!campaign?.publishedSnapshot) return { verified: false };

  const snapshot = campaign.publishedSnapshot as Record<string, unknown>;
  const tasks = publishedCampaignTasks(snapshot);
  const matchedTask = findMatchingOfficialTelegramGroupTask(tasks, officialGroupUrl);
  if (!matchedTask) return { verified: false };

  const now = new Date();
  const [existingCompletion] = await tx.select().from(campaignTaskCompletions)
    .where(and(
      eq(campaignTaskCompletions.campaignId, campaign.id),
      eq(campaignTaskCompletions.userClerkId, userClerkId),
      eq(campaignTaskCompletions.taskId, matchedTask.id),
    ))
    .limit(1);

  let completionId: string;
  if (existingCompletion) {
    completionId = existingCompletion.id;
    if (existingCompletion.verificationStatus !== "verified") {
      await tx.update(campaignTaskCompletions)
        .set({ verificationStatus: "verified", completedAt: now })
        .where(eq(campaignTaskCompletions.id, existingCompletion.id));
    }
  } else {
    const [inserted] = await tx.insert(campaignTaskCompletions)
      .values({
        campaignId: campaign.id,
        userClerkId,
        taskId: matchedTask.id,
        verificationStatus: "verified",
        completedAt: now,
      })
      .onConflictDoNothing()
      .returning({ id: campaignTaskCompletions.id });
    if (inserted) {
      completionId = inserted.id;
    } else {
      const [concurrent] = await tx.select({ id: campaignTaskCompletions.id })
        .from(campaignTaskCompletions)
        .where(and(
          eq(campaignTaskCompletions.campaignId, campaign.id),
          eq(campaignTaskCompletions.userClerkId, userClerkId),
          eq(campaignTaskCompletions.taskId, matchedTask.id),
        ))
        .limit(1);
      if (!concurrent) return { verified: false };
      completionId = concurrent.id;
    }
  }

  const referralRewardAmount = typeof snapshot.referralRewardAmount === "string"
    ? snapshot.referralRewardAmount
    : campaign.referralRewardAmount;
  const tokenSymbol = typeof snapshot.tokenSymbol === "string"
    ? snapshot.tokenSymbol
    : campaign.tokenSymbol;

  if (referralRewardAmount) {
    await accrueReferralRewardsForTaskCompletion(tx, {
      campaignId: campaign.id,
      referredUserId: userClerkId,
      sourceCompletionId: completionId,
      referralRewardAmount,
      tokenSymbol,
    });
  }

  await tx.insert(telegramOnboardingAuditLogs).values({
    targetUserId: userClerkId,
    actorUserId: null,
    action: "official_task_auto_verified",
    details: `Auto-verified Official Campaign Telegram group task ${matchedTask.id}.`,
  });

  return { verified: true, campaignId: campaign.id, taskId: matchedTask.id };
}

export async function hasVerifiedOfficialTelegramTask(
  userClerkId: string,
  officialGroupUrl: string,
  database: typeof db = db,
): Promise<boolean> {
  const [officialSettings] = await database.select({ campaignId: officialCampaignSettings.campaignId })
    .from(officialCampaignSettings)
    .where(eq(officialCampaignSettings.id, "primary"))
    .limit(1);
  if (!officialSettings?.campaignId) return false;
  const [campaign] = await database.select().from(projectCampaigns)
    .where(and(
      eq(projectCampaigns.id, officialSettings.campaignId),
      eq(projectCampaigns.isOfficial, true),
    ))
    .limit(1);
  if (!campaign?.publishedSnapshot) return false;
  const tasks = publishedCampaignTasks(campaign.publishedSnapshot as Record<string, unknown>);
  const matchedTask = findMatchingOfficialTelegramGroupTask(tasks, officialGroupUrl);
  if (!matchedTask) return false;
  const [completion] = await database.select({ verificationStatus: campaignTaskCompletions.verificationStatus })
    .from(campaignTaskCompletions)
    .where(and(
      eq(campaignTaskCompletions.campaignId, campaign.id),
      eq(campaignTaskCompletions.userClerkId, userClerkId),
      eq(campaignTaskCompletions.taskId, matchedTask.id),
      eq(campaignTaskCompletions.verificationStatus, "verified"),
    ))
    .limit(1);
  return Boolean(completion);
}

export async function buildAccountOnboardingState(
  account: AppUser,
  database: typeof db = db,
) {
  const settings = await requireTelegramOnboardingSettings(database);
  const [state] = await database.select().from(userTelegramOnboarding)
    .where(eq(userTelegramOnboarding.clerkUserId, account.clerkUserId))
    .limit(1);
  const [referral] = await database.select({ code: referralLinks.code })
    .from(referralLinks)
    .where(eq(referralLinks.ownerUserId, account.clerkUserId))
    .limit(1);
  const gateStatus = evaluateOnboardingGate(account, settings, state ?? null);
  const officialTelegramTaskVerified = await hasVerifiedOfficialTelegramTask(
    account.clerkUserId,
    settings.officialGroupUrl,
    database,
  );
  return {
    gateStatus,
    onboardingRequired: gateStatus === "required",
    onboardingEnabled: settings.onboardingEnabled,
    telegramVerificationRequired: settings.telegramVerificationRequired,
    accountConfirmationRequired: settings.accountConfirmationRequired,
    userId: account.clerkUserId,
    email: account.email,
    officialGroupTitle: settings.officialGroupTitle,
    officialGroupUrl: settings.officialGroupUrl,
    botUsername: normalizeBotUsername(settings.botUsername),
    companyTelegramHandle: normalizeBotUsername(settings.companyTelegramHandle),
    qrCodeEnabled: settings.qrCodeEnabled,
    welcomeHeadline: settings.welcomeHeadline,
    welcomeMessage: settings.welcomeMessage,
    instructions: settings.instructions,
    telegramVerificationStatus: state?.telegramVerificationStatus ?? "unverified",
    telegramUserId: state?.telegramUserId ?? null,
    telegramUsername: state?.telegramUsername ?? null,
    telegramVerifiedAt: state?.telegramVerifiedAt?.toISOString() ?? null,
    telegramMembershipStatus: state?.telegramMembershipStatus ?? null,
    accountConfirmedAt: state?.accountConfirmedAt?.toISOString() ?? null,
    referralLinkActivatedAt: state?.referralLinkActivatedAt?.toISOString() ?? null,
    onboardingCompletedAt: state?.onboardingCompletedAt?.toISOString() ?? null,
    grandfatheredAt: state?.grandfatheredAt?.toISOString() ?? null,
    referralCode: referral?.code ?? null,
    lastFailureReason: state?.lastFailureReason ?? null,
    officialTelegramTaskVerified,
    botReadiness: getTelegramBotReadiness(settings),
  };
}

export function verifyTelegramWebhookSecret(supplied: string | undefined, expected: string | undefined): boolean {
  if (!expected || !supplied) return false;
  const a = Buffer.from(supplied, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export interface TelegramWebhookMessageFrom {
  id: number | string;
  is_bot?: boolean;
  username?: string;
  first_name?: string;
  last_name?: string;
}

export interface TelegramWebhookPayload {
  message?: {
    text?: string;
    chat?: { id: number | string };
    from?: TelegramWebhookMessageFrom;
  };
}

export interface ProcessTelegramWebhookResult {
  handled: boolean;
  outcome:
    | "ignored"
    | "token_invalid"
    | "not_configured"
    | "bot_rejected"
    | "not_a_member"
    | "duplicate_telegram"
    | "verified";
  clerkUserId?: string;
  officialTaskAutoVerified?: boolean;
}

export async function processTelegramWebhookUpdate(
  payload: TelegramWebhookPayload,
  options: {
    database?: typeof db;
    botToken?: string;
    fetchImpl?: TelegramFetchFn;
  } = {},
): Promise<ProcessTelegramWebhookResult> {
  const database = options.database ?? db;
  const botToken = options.botToken ?? process.env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
  const fetchImpl = options.fetchImpl ?? (fetch as unknown as TelegramFetchFn);

  const text = payload.message?.text?.trim() ?? "";
  const from = payload.message?.from;
  const replyChatId = payload.message?.chat?.id ?? from?.id;
  const match = text.match(/^\/start(?:@[A-Za-z0-9_]+)?\s+([A-Za-z0-9_-]{16,80})$/);
  if (!match || !from?.id) {
    return { handled: false, outcome: "ignored" };
  }
  if (from.is_bot) {
    return { handled: true, outcome: "bot_rejected" };
  }

  const rawToken = match[1];
  const tokenHash = hashTelegramVerificationToken(rawToken);
  const now = new Date();
  const [tokenRow] = await database.select().from(telegramVerificationTokens)
    .where(and(
      eq(telegramVerificationTokens.tokenHash, tokenHash),
      isNull(telegramVerificationTokens.consumedAt),
      gt(telegramVerificationTokens.expiresAt, now),
    ))
    .limit(1);

  if (!tokenRow) {
    if (botToken && replyChatId !== undefined) {
      await sendTelegramBotReply(
        botToken,
        replyChatId,
        "This verification link is invalid or expired. Return to Airdrop Launchpad and click Verify Telegram Account to start a fresh check.",
        fetchImpl,
      );
    }
    return { handled: true, outcome: "token_invalid" };
  }

  const settings = await requireTelegramOnboardingSettings(database);
  const chatId = settings.officialGroupChatId?.trim();
  if (!botToken || !chatId) {
    return { handled: true, outcome: "not_configured", clerkUserId: tokenRow.clerkUserId };
  }

  const telegramUserId = String(from.id);
  const membership = await checkTelegramGroupMembership(botToken, chatId, telegramUserId, fetchImpl);
  if (!membership.ok || !membership.isMember) {
    const failureReason = membership.ok
      ? "You have not joined the official Telegram group yet. Join the group first, then retry verification."
      : (membership.errorMessage ?? "Telegram group membership could not be confirmed.");
    await database.transaction(async (tx) => {
      await tx.insert(userTelegramOnboarding).values({
        clerkUserId: tokenRow.clerkUserId,
        telegramVerificationStatus: "failed",
        telegramMembershipCheckedAt: now,
        telegramMembershipStatus: membership.status,
        lastFailureReason: failureReason,
        updatedAt: now,
      }).onConflictDoUpdate({
        target: userTelegramOnboarding.clerkUserId,
        set: {
          telegramVerificationStatus: "failed",
          telegramMembershipCheckedAt: now,
          telegramMembershipStatus: membership.status,
          lastFailureReason: failureReason,
          updatedAt: now,
        },
      });
      await tx.insert(telegramOnboardingAuditLogs).values({
        targetUserId: tokenRow.clerkUserId,
        actorUserId: null,
        action: "telegram_verification_failed",
        telegramUserId,
        details: failureReason,
      });
    });
    if (replyChatId !== undefined) {
      await sendTelegramBotReply(botToken, replyChatId, failureReason, fetchImpl);
    }
    return { handled: true, outcome: "not_a_member", clerkUserId: tokenRow.clerkUserId };
  }

  const txOutcome = await database.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`telegram-user:${telegramUserId}`}))`);
    const [lockedToken] = await tx.select().from(telegramVerificationTokens)
      .where(and(
        eq(telegramVerificationTokens.id, tokenRow.id),
        isNull(telegramVerificationTokens.consumedAt),
        gt(telegramVerificationTokens.expiresAt, new Date()),
      ))
      .for("update")
      .limit(1);
    if (!lockedToken || lockedToken.clerkUserId !== tokenRow.clerkUserId) {
      return { outcome: "token_invalid" as const, officialTaskAutoVerified: false };
    }

    const [existingLink] = await tx.select({ clerkUserId: userTelegramOnboarding.clerkUserId })
      .from(userTelegramOnboarding)
      .where(eq(userTelegramOnboarding.telegramUserId, telegramUserId))
      .limit(1);

    if (existingLink && existingLink.clerkUserId !== tokenRow.clerkUserId) {
      const duplicateReason = "This Telegram account is already linked to another Airdrop Launchpad account.";
      await tx.update(telegramVerificationTokens)
        .set({ consumedAt: new Date(), telegramUserId })
        .where(eq(telegramVerificationTokens.id, tokenRow.id));
      await tx.insert(userTelegramOnboarding).values({
        clerkUserId: tokenRow.clerkUserId,
        telegramVerificationStatus: "failed",
        telegramMembershipCheckedAt: now,
        telegramMembershipStatus: membership.status,
        lastFailureReason: duplicateReason,
        updatedAt: now,
      }).onConflictDoUpdate({
        target: userTelegramOnboarding.clerkUserId,
        set: {
          telegramVerificationStatus: "failed",
          telegramMembershipCheckedAt: now,
          telegramMembershipStatus: membership.status,
          lastFailureReason: duplicateReason,
          updatedAt: now,
        },
      });
      await tx.insert(telegramOnboardingAuditLogs).values({
        targetUserId: tokenRow.clerkUserId,
        actorUserId: null,
        action: "telegram_duplicate_blocked",
        telegramUserId,
        details: duplicateReason,
      });
      return { outcome: "duplicate_telegram" as const, officialTaskAutoVerified: false };
    }

    const [previousOnboarding] = await tx.select({
      onboardingCompletedAt: userTelegramOnboarding.onboardingCompletedAt,
      telegramUsername: userTelegramOnboarding.telegramUsername,
      telegramUserId: userTelegramOnboarding.telegramUserId,
    }).from(userTelegramOnboarding)
      .where(eq(userTelegramOnboarding.clerkUserId, tokenRow.clerkUserId))
      .limit(1);

    const cleanUsername = normalizeTelegramHandle(from.username) || null;
    const normUsername = normalizedTelegramHandleKey(cleanUsername);

    await tx.update(telegramVerificationTokens)
      .set({ consumedAt: now, telegramUserId })
      .where(eq(telegramVerificationTokens.id, tokenRow.id));

    await tx.insert(userTelegramOnboarding).values({
      clerkUserId: tokenRow.clerkUserId,
      telegramUserId,
      telegramUsername: cleanUsername,
      normalizedTelegramUsername: normUsername,
      telegramFirstName: from.first_name?.trim() || null,
      telegramLastName: from.last_name?.trim() || null,
      telegramVerificationStatus: "verified",
      telegramVerifiedAt: now,
      telegramMembershipCheckedAt: now,
      telegramMembershipStatus: membership.status,
      lastFailureReason: null,
      updatedAt: now,
    }).onConflictDoUpdate({
      target: userTelegramOnboarding.clerkUserId,
      set: {
        telegramUserId,
        telegramUsername: cleanUsername,
        normalizedTelegramUsername: normUsername,
        telegramFirstName: from.first_name?.trim() || null,
        telegramLastName: from.last_name?.trim() || null,
        telegramVerificationStatus: "verified",
        telegramVerifiedAt: now,
        telegramMembershipCheckedAt: now,
        telegramMembershipStatus: membership.status,
        lastFailureReason: null,
        updatedAt: now,
      },
    });

    const isProfileUpdate = Boolean(previousOnboarding?.onboardingCompletedAt);
    const handleChange = await recordTelegramHandleChange(tx, {
      clerkUserId: tokenRow.clerkUserId,
      telegramUserId,
      newUsername: cleanUsername,
      changeSource: isProfileUpdate ? "user_profile_update" : "telegram_verification",
      changedByUserId: tokenRow.clerkUserId,
      reason: isProfileUpdate
        ? "Verified Telegram identity updated by user from profile."
        : "Captured during Telegram bot verification.",
      now,
    });

    await tx.insert(telegramOnboardingAuditLogs).values({
      targetUserId: tokenRow.clerkUserId,
      actorUserId: isProfileUpdate ? tokenRow.clerkUserId : null,
      action: isProfileUpdate ? "telegram_identity_updated" : "telegram_verified",
      telegramUserId,
      details: handleChange.changed && handleChange.previousUsername
        ? `Verified Telegram identity updated from @${handleChange.previousUsername} to @${handleChange.currentUsername} (${membership.status}).`
        : `Verified Telegram group membership (${membership.status}).`,
    });

    const autoTask = await autoVerifyOfficialTelegramTask(
      tx,
      tokenRow.clerkUserId,
      settings.officialGroupUrl,
    );

    if (!settings.accountConfirmationRequired) {
      const referral = await ensureReferralLink(tx, tokenRow.clerkUserId);
      await tx.update(userTelegramOnboarding).set({
        accountConfirmedAt: now,
        referralLinkActivatedAt: now,
        onboardingCompletedAt: now,
        updatedAt: now,
      }).where(eq(userTelegramOnboarding.clerkUserId, tokenRow.clerkUserId));
      await tx.insert(telegramOnboardingAuditLogs).values({
        targetUserId: tokenRow.clerkUserId,
        actorUserId: tokenRow.clerkUserId,
        action: "onboarding_auto_completed",
        telegramUserId,
        details: `Onboarding was automatically completed because account confirmation is disabled. Referral link ${referral.code} was activated.`,
      });
    }

    return { outcome: "verified" as const, officialTaskAutoVerified: autoTask.verified };
  });

  if (replyChatId !== undefined) {
    const reply = txOutcome.outcome === "duplicate_telegram"
      ? "This Telegram account is already linked to another Airdrop Launchpad account and cannot be reused."
      : txOutcome.outcome === "token_invalid"
        ? "This verification link is invalid, expired, or already used. Return to Airdrop Launchpad and start verification again."
        : settings.accountConfirmationRequired
          ? "Your Telegram account and official group membership are verified. Return to Airdrop Launchpad to confirm your account and activate your referral link."
          : "Your Telegram account and official group membership are verified. Your Airdrop Launchpad User Dashboard is now unlocked.";
    await sendTelegramBotReply(botToken, replyChatId, reply, fetchImpl);
  }

  return {
    handled: true,
    outcome: txOutcome.outcome,
    clerkUserId: tokenRow.clerkUserId,
    officialTaskAutoVerified: txOutcome.officialTaskAutoVerified,
  };
}

export async function getRecentAuditLogsForUser(targetUserId: string, database: typeof db = db) {
  const rows = await database.select().from(telegramOnboardingAuditLogs)
    .where(eq(telegramOnboardingAuditLogs.targetUserId, targetUserId))
    .orderBy(desc(telegramOnboardingAuditLogs.createdAt))
    .limit(8);
  return rows.map((row) => ({
    id: row.id,
    action: row.action,
    actorUserId: row.actorUserId,
    telegramUserId: row.telegramUserId,
    details: row.details,
    createdAt: row.createdAt.toISOString(),
  }));
}
