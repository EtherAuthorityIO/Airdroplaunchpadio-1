import { Router, type IRouter } from "express";
import { and, count, desc, eq, isNull, sql } from "drizzle-orm";
import {
  CheckTelegramOnboardingVerificationResponse,
  ConfirmAccountOnboardingResponse,
  CorrectAdminUserSponsorBody,
  CorrectAdminUserSponsorParams,
  CorrectAdminUserSponsorResponse,
  CorrectAdminUserTelegramIdentityBody,
  CorrectAdminUserTelegramIdentityParams,
  CorrectAdminUserTelegramIdentityResponse,
  GetAccountOnboardingStateResponse,
  GetAdminTelegramOnboardingSettingsResponse,
  HandleTelegramOnboardingWebhookResponse,
  ListAdminReferralAuditResponse,
  ListAdminTelegramOnboardingUsersQueryParams,
  ListAdminTelegramOnboardingUsersResponse,
  RecoverAdminTelegramOnboardingUserBody,
  RecoverAdminTelegramOnboardingUserParams,
  RecoverAdminTelegramOnboardingUserResponse,
  RegisterTelegramOnboardingWebhookResponse,
  StartTelegramOnboardingVerificationResponse,
  UpdateAdminTelegramOnboardingSettingsBody,
  UpdateAdminTelegramOnboardingSettingsResponse,
} from "@workspace/api-zod";
import {
  adminActivity,
  appUsers,
  db,
  referralLinks,
  referralRelationships,
  referralSponsorAuditLogs,
  telegramOnboardingAuditLogs,
  telegramOnboardingSettings,
  telegramVerificationTokens,
  userTelegramHandleHistory,
  userTelegramOnboarding,
  type AppUser,
  type TelegramOnboardingSettings,
} from "@workspace/db";
import { requireAccount, requireAdmin } from "../lib/authz";
import {
  ensureReferralLink,
  normalizeTelegramHandle,
  normalizedTelegramHandleKey,
  recordTelegramHandleChange,
  resolveReferralSponsor,
  wouldCreateReferralCycle,
} from "../lib/referral-profile";
import { normalizeEmailAddress } from "../lib/email-address";
import {
  buildAccountOnboardingState,
  checkTelegramGroupMembership,
  evaluateOnboardingGate,
  generateTelegramVerificationToken,
  getRecentAuditLogsForUser,
  getTelegramBotReadiness,
  isValidTelegramGroupUrl,
  normalizeBotUsername,
  processTelegramWebhookUpdate,
  registerTelegramWebhook,
  requireTelegramOnboardingSettings,
  TELEGRAM_ONBOARDING_SETTINGS_ID,
  TELEGRAM_TOKEN_TTL_MS,
  TELEGRAM_VERIFY_MAX_ATTEMPTS,
  TELEGRAM_VERIFY_WINDOW_MS,
  verifyTelegramWebhookSecret,
  type TelegramWebhookPayload,
} from "../lib/telegram-onboarding";
import { HttpError } from "../middlewares/errors";

const router: IRouter = Router();
const ADMIN_USERS_PAGE_SIZE = 25;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function buildAdminSponsorSummary(clerkUserId: string | null | undefined) {
  if (!clerkUserId) return null;
  const [user] = await db.select({
    clerkUserId: appUsers.clerkUserId,
    internalUserId: appUsers.internalUserId,
    email: appUsers.email,
  }).from(appUsers)
    .where(eq(appUsers.clerkUserId, clerkUserId))
    .limit(1);
  if (!user) return null;
  const [[tg], [link]] = await Promise.all([
    db.select({ telegramUsername: userTelegramOnboarding.telegramUsername })
      .from(userTelegramOnboarding)
      .where(eq(userTelegramOnboarding.clerkUserId, clerkUserId))
      .limit(1),
    db.select({ code: referralLinks.code })
      .from(referralLinks)
      .where(eq(referralLinks.ownerUserId, clerkUserId))
      .limit(1),
  ]);
  return {
    clerkUserId: user.clerkUserId,
    internalUserId: user.internalUserId,
    email: user.email,
    telegramUsername: tg?.telegramUsername ?? null,
    referralCode: link?.code ?? null,
  };
}

async function findActiveUserByIdentifier(rawIdentifier: string): Promise<AppUser | null> {
  const trimmed = rawIdentifier.trim();
  if (!trimmed) return null;

  const [byClerk] = await db.select().from(appUsers)
    .where(and(eq(appUsers.clerkUserId, trimmed), eq(appUsers.status, "active")))
    .limit(1);
  if (byClerk) return byClerk;

  if (UUID_PATTERN.test(trimmed)) {
    const [byInternal] = await db.select().from(appUsers)
      .where(and(eq(appUsers.internalUserId, trimmed), eq(appUsers.status, "active")))
      .limit(1);
    if (byInternal) return byInternal;
  }

  if (trimmed.includes("@") && !trimmed.startsWith("@")) {
    const [byEmail] = await db.select().from(appUsers)
      .where(and(eq(appUsers.normalizedEmail, normalizeEmailAddress(trimmed)), eq(appUsers.status, "active")))
      .limit(1);
    if (byEmail) return byEmail;
  }

  const resolvedSponsor = await resolveReferralSponsor(db, trimmed);
  if (resolvedSponsor) {
    const [byRef] = await db.select().from(appUsers)
      .where(and(eq(appUsers.clerkUserId, resolvedSponsor.clerkUserId), eq(appUsers.status, "active")))
      .limit(1);
    if (byRef) return byRef;
  }

  return null;
}

async function buildAdminUserItem(
  user: AppUser,
  settings: TelegramOnboardingSettings,
  prefetchedState?: typeof userTelegramOnboarding.$inferSelect | null,
) {
  const state = prefetchedState !== undefined
    ? prefetchedState
    : (await db.select().from(userTelegramOnboarding)
      .where(eq(userTelegramOnboarding.clerkUserId, user.clerkUserId))
      .limit(1))[0] ?? null;

  const [
    [link],
    [sponsorRel],
    [directCount],
    historyRows,
    recentLogs,
  ] = await Promise.all([
    db.select({ code: referralLinks.code })
      .from(referralLinks)
      .where(eq(referralLinks.ownerUserId, user.clerkUserId))
      .limit(1),
    db.select({ referrerUserId: referralRelationships.referrerUserId })
      .from(referralRelationships)
      .where(eq(referralRelationships.referredUserId, user.clerkUserId))
      .limit(1),
    db.select({ total: count() })
      .from(referralRelationships)
      .where(eq(referralRelationships.referrerUserId, user.clerkUserId)),
    db.select().from(userTelegramHandleHistory)
      .where(eq(userTelegramHandleHistory.clerkUserId, user.clerkUserId))
      .orderBy(desc(userTelegramHandleHistory.activeFrom))
      .limit(20),
    getRecentAuditLogsForUser(user.clerkUserId),
  ]);

  const sponsor = sponsorRel ? await buildAdminSponsorSummary(sponsorRel.referrerUserId) : null;
  const gateStatus = evaluateOnboardingGate(user, settings, state);
  const verificationStatus = state?.telegramVerificationStatus ?? "unverified";

  return {
    clerkUserId: user.clerkUserId,
    internalUserId: user.internalUserId,
    email: user.email,
    role: user.role,
    registeredAt: user.createdAt.toISOString(),
    gateStatus,
    telegramVerificationStatus: verificationStatus,
    telegramUserId: state?.telegramUserId ?? null,
    telegramUsername: state?.telegramUsername ?? null,
    telegramVerifiedAt: state?.telegramVerifiedAt?.toISOString() ?? null,
    telegramMembershipStatus: state?.telegramMembershipStatus ?? null,
    accountConfirmedAt: state?.accountConfirmedAt?.toISOString() ?? null,
    onboardingCompletedAt: state?.onboardingCompletedAt?.toISOString() ?? null,
    grandfatheredAt: state?.grandfatheredAt?.toISOString() ?? null,
    lastFailureReason: state?.lastFailureReason ?? null,
    referralCode: link?.code ?? null,
    directReferralsCount: Number(directCount?.total ?? 0),
    sponsor,
    handleHistory: historyRows.map((row) => ({
      id: row.id,
      telegramUsername: row.telegramUsername,
      telegramUserId: row.telegramUserId,
      changeSource: row.changeSource,
      reason: row.reason,
      activeFrom: row.activeFrom.toISOString(),
      activeUntil: row.activeUntil?.toISOString() ?? null,
    })),
    recentLogs,
  };
}

async function buildAdminSettingsResponse() {
  const settings = await requireTelegramOnboardingSettings();
  const [users, states, defaultSponsor] = await Promise.all([
    db.select({
      clerkUserId: appUsers.clerkUserId,
      role: appUsers.role,
      createdAt: appUsers.createdAt,
    }).from(appUsers),
    db.select().from(userTelegramOnboarding),
    buildAdminSponsorSummary(settings.defaultSponsorUserId),
  ]);
  const stateByUser = new Map(states.map((row) => [row.clerkUserId, row]));
  let completed = 0;
  let grandfathered = 0;
  let verifiedAwaitingConfirmation = 0;
  let pending = 0;
  let unverified = 0;
  let failed = 0;

  for (const user of users) {
    const state = stateByUser.get(user.clerkUserId) ?? null;
    const gate = evaluateOnboardingGate(user, settings, state);
    if (gate === "completed") completed += 1;
    else if (gate === "grandfathered") grandfathered += 1;
    else if (state?.telegramVerificationStatus === "verified") verifiedAwaitingConfirmation += 1;
    else if (state?.telegramVerificationStatus === "pending") pending += 1;
    else if (state?.telegramVerificationStatus === "failed") failed += 1;
    else unverified += 1;
  }

  return GetAdminTelegramOnboardingSettingsResponse.parse({
    onboardingEnabled: settings.onboardingEnabled,
    telegramVerificationRequired: settings.telegramVerificationRequired,
    accountConfirmationRequired: settings.accountConfirmationRequired,
    existingUserPolicy: settings.existingUserPolicy,
    existingUserCutoffAt: settings.existingUserCutoffAt.toISOString(),
    officialGroupTitle: settings.officialGroupTitle,
    officialGroupUrl: settings.officialGroupUrl,
    officialGroupChatId: settings.officialGroupChatId,
    botUsername: normalizeBotUsername(settings.botUsername),
    companyTelegramHandle: normalizeBotUsername(settings.companyTelegramHandle),
    qrCodeEnabled: settings.qrCodeEnabled,
    defaultSponsorUserId: settings.defaultSponsorUserId,
    defaultSponsor,
    welcomeHeadline: settings.welcomeHeadline,
    welcomeMessage: settings.welcomeMessage,
    instructions: settings.instructions,
    updatedAt: settings.updatedAt.toISOString(),
    botReadiness: getTelegramBotReadiness(settings),
    summary: {
      totalUsers: users.length,
      completed,
      grandfathered,
      verifiedAwaitingConfirmation,
      pending,
      unverified,
      failed,
    },
  });
}

router.get("/account/onboarding", async (req, res): Promise<void> => {
  const account = await requireAccount(req);
  const state = await buildAccountOnboardingState(account);
  res.json(GetAccountOnboardingStateResponse.parse(state));
});

router.post("/account/onboarding/telegram/start", async (req, res): Promise<void> => {
  const account = await requireAccount(req);
  const settings = await requireTelegramOnboardingSettings();
  const readiness = getTelegramBotReadiness(settings);
  if (!readiness.readyForLiveVerification) {
    throw new HttpError(
      503,
      "TELEGRAM_BOT_NOT_CONFIGURED",
      "Telegram verification is not ready yet. An Admin must configure the bot credentials, public webhook URL, official group, and bot username.",
    );
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + TELEGRAM_TOKEN_TTL_MS);
  const { rawToken, tokenHash, tokenHint } = generateTelegramVerificationToken();

  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`telegram-start:${account.clerkUserId}`}))`);
    const [existing] = await tx.select().from(userTelegramOnboarding)
      .where(eq(userTelegramOnboarding.clerkUserId, account.clerkUserId))
      .for("update")
      .limit(1);

    const windowStartedAt = existing?.verificationWindowStartedAt ?? null;
    const withinWindow = windowStartedAt !== null
      && now.getTime() - windowStartedAt.getTime() < TELEGRAM_VERIFY_WINDOW_MS;
    const nextAttempts = withinWindow ? (existing?.verificationAttemptsInWindow ?? 0) + 1 : 1;
    if (nextAttempts > TELEGRAM_VERIFY_MAX_ATTEMPTS) {
      throw new HttpError(
        429,
        "TELEGRAM_VERIFICATION_RATE_LIMITED",
        "Too many Telegram verification attempts. Wait 15 minutes before trying again.",
      );
    }

    await tx.insert(userTelegramOnboarding).values({
      clerkUserId: account.clerkUserId,
      telegramVerificationStatus: existing?.telegramVerificationStatus === "verified" ? "verified" : "pending",
      lastFailureReason: null,
      verificationAttemptsInWindow: nextAttempts,
      verificationWindowStartedAt: withinWindow ? windowStartedAt : now,
      updatedAt: now,
    }).onConflictDoUpdate({
      target: userTelegramOnboarding.clerkUserId,
      set: {
        telegramVerificationStatus: existing?.telegramVerificationStatus === "verified" ? "verified" : "pending",
        lastFailureReason: null,
        verificationAttemptsInWindow: nextAttempts,
        verificationWindowStartedAt: withinWindow ? windowStartedAt : now,
        updatedAt: now,
      },
    });

    await tx.insert(telegramVerificationTokens).values({
      clerkUserId: account.clerkUserId,
      tokenHash,
      expiresAt,
    });

    await tx.insert(telegramOnboardingAuditLogs).values({
      targetUserId: account.clerkUserId,
      actorUserId: account.clerkUserId,
      action: "verification_started",
      details: `Issued Telegram verification token ending in ${tokenHint}.`,
    });
  });

  const botUsername = normalizeBotUsername(settings.botUsername);
  res.json(StartTelegramOnboardingVerificationResponse.parse({
    botDeepLink: `https://t.me/${encodeURIComponent(botUsername)}?start=${encodeURIComponent(rawToken)}`,
    expiresAt: expiresAt.toISOString(),
    tokenHint,
  }));
});

router.post("/account/onboarding/telegram/check", async (req, res): Promise<void> => {
  const account = await requireAccount(req);
  const settings = await requireTelegramOnboardingSettings();
  const [existing] = await db.select().from(userTelegramOnboarding)
    .where(eq(userTelegramOnboarding.clerkUserId, account.clerkUserId))
    .limit(1);

  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
  const chatId = settings.officialGroupChatId?.trim() ?? "";
  if (existing?.telegramUserId && botToken && chatId) {
    if (
      existing.telegramMembershipCheckedAt
      && Date.now() - existing.telegramMembershipCheckedAt.getTime() < 5_000
    ) {
      res.json(CheckTelegramOnboardingVerificationResponse.parse(await buildAccountOnboardingState(account)));
      return;
    }
    const membership = await checkTelegramGroupMembership(botToken, chatId, existing.telegramUserId);
    const now = new Date();
    if (membership.ok && !membership.isMember && !existing.onboardingCompletedAt) {
      await db.update(userTelegramOnboarding).set({
        telegramVerificationStatus: "failed",
        telegramMembershipCheckedAt: now,
        telegramMembershipStatus: membership.status,
        lastFailureReason: "You are no longer a member of the official Telegram group. Rejoin the group and verify again.",
        updatedAt: now,
      }).where(eq(userTelegramOnboarding.clerkUserId, account.clerkUserId));
    } else if (membership.ok && membership.isMember) {
      await db.update(userTelegramOnboarding).set({
        telegramMembershipCheckedAt: now,
        telegramMembershipStatus: membership.status,
        updatedAt: now,
      }).where(eq(userTelegramOnboarding.clerkUserId, account.clerkUserId));
    }
  }

  const state = await buildAccountOnboardingState(account);
  res.json(CheckTelegramOnboardingVerificationResponse.parse(state));
});

router.post("/account/onboarding/confirm", async (req, res): Promise<void> => {
  const account = await requireAccount(req);
  const settings = await requireTelegramOnboardingSettings();
  const now = new Date();

  const referralCode = await db.transaction(async (tx) => {
    const [existing] = await tx.select().from(userTelegramOnboarding)
      .where(eq(userTelegramOnboarding.clerkUserId, account.clerkUserId))
      .for("update")
      .limit(1);

    if (
      settings.onboardingEnabled
      && settings.telegramVerificationRequired
      && existing?.telegramVerificationStatus !== "verified"
    ) {
      throw new HttpError(
        409,
        "TELEGRAM_VERIFICATION_REQUIRED",
        "Verify your Telegram account and official group membership before confirming your account.",
      );
    }

    const referral = await ensureReferralLink(tx, account.clerkUserId);

    await tx.insert(userTelegramOnboarding).values({
      clerkUserId: account.clerkUserId,
      telegramVerificationStatus: existing?.telegramVerificationStatus ?? "unverified",
      accountConfirmedAt: existing?.accountConfirmedAt ?? now,
      referralLinkActivatedAt: existing?.referralLinkActivatedAt ?? now,
      onboardingCompletedAt: existing?.onboardingCompletedAt ?? now,
      updatedAt: now,
    }).onConflictDoUpdate({
      target: userTelegramOnboarding.clerkUserId,
      set: {
        accountConfirmedAt: existing?.accountConfirmedAt ?? now,
        referralLinkActivatedAt: existing?.referralLinkActivatedAt ?? now,
        onboardingCompletedAt: existing?.onboardingCompletedAt ?? now,
        updatedAt: now,
      },
    });

    await tx.insert(telegramOnboardingAuditLogs).values({
      targetUserId: account.clerkUserId,
      actorUserId: account.clerkUserId,
      action: "account_confirmed",
      telegramUserId: existing?.telegramUserId ?? null,
      details: "User confirmed account details and activated their personal referral link.",
    });

    return referral.code;
  });

  const state = await buildAccountOnboardingState(account);
  res.json(ConfirmAccountOnboardingResponse.parse({ state, referralCode }));
});

router.post("/telegram/webhook", async (req, res): Promise<void> => {
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!expectedSecret) {
    throw new HttpError(
      503,
      "TELEGRAM_WEBHOOK_NOT_CONFIGURED",
      "Telegram webhook secret is not configured on the server.",
    );
  }
  const suppliedSecret = req.header("x-telegram-bot-api-secret-token");
  if (!verifyTelegramWebhookSecret(suppliedSecret, expectedSecret)) {
    throw new HttpError(401, "INVALID_TELEGRAM_WEBHOOK_SECRET", "Invalid Telegram webhook signature.");
  }

  await processTelegramWebhookUpdate((req.body ?? {}) as TelegramWebhookPayload);
  res.json(HandleTelegramOnboardingWebhookResponse.parse({ ok: true }));
});

router.get("/admin/telegram-onboarding/settings", async (req, res): Promise<void> => {
  await requireAdmin(req);
  res.json(await buildAdminSettingsResponse());
});

router.post("/admin/telegram-onboarding/webhook/register", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const settings = await requireTelegramOnboardingSettings();
  const readiness = getTelegramBotReadiness(settings);
  if (!readiness.readyForLiveVerification) {
    throw new HttpError(
      503,
      "TELEGRAM_BOT_NOT_CONFIGURED",
      "Configure the bot token, webhook secret, public webhook URL, official group, and bot username before registering the webhook.",
    );
  }

  const registration = await registerTelegramWebhook(
    process.env.TELEGRAM_BOT_TOKEN?.trim() ?? "",
    process.env.TELEGRAM_WEBHOOK_SECRET?.trim() ?? "",
    process.env.TELEGRAM_WEBHOOK_URL?.trim() ?? "",
  );
  await db.insert(adminActivity).values({
    actorUserId: admin.clerkUserId,
    action: "telegram_webhook_registered",
    targetId: registration.webhookUrl,
  });
  res.json(RegisterTelegramOnboardingWebhookResponse.parse({
    registered: true,
    webhookUrl: registration.webhookUrl,
  }));
});

router.put("/admin/telegram-onboarding/settings", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const parsed = UpdateAdminTelegramOnboardingSettingsBody.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, "INVALID_TELEGRAM_ONBOARDING_SETTINGS", "Complete all required Community & Onboarding fields.");
  }
  const officialGroupUrl = parsed.data.officialGroupUrl.trim();
  if (!isValidTelegramGroupUrl(officialGroupUrl)) {
    throw new HttpError(400, "INVALID_TELEGRAM_GROUP_URL", "Enter a valid Telegram link starting with https://t.me/ or leave blank.");
  }
  const botUsername = normalizeBotUsername(parsed.data.botUsername);
  if (botUsername && !/^[A-Za-z0-9_]{3,64}$/.test(botUsername)) {
    throw new HttpError(400, "INVALID_TELEGRAM_BOT_USERNAME", "Enter a valid Telegram bot username without spaces or @.");
  }
  const companyTelegramHandle = normalizeBotUsername(parsed.data.companyTelegramHandle ?? "");
  if (companyTelegramHandle && !/^[A-Za-z0-9_]{3,64}$/.test(companyTelegramHandle)) {
    throw new HttpError(400, "INVALID_COMPANY_TELEGRAM_HANDLE", "Enter a valid company Telegram handle without spaces.");
  }
  const officialGroupChatId = parsed.data.officialGroupChatId?.trim() || null;

  let resolvedDefaultSponsorId: string | null | undefined = undefined;
  if (parsed.data.defaultSponsorUserId !== undefined) {
    const rawDefault = parsed.data.defaultSponsorUserId?.trim() ?? "";
    if (!rawDefault) {
      resolvedDefaultSponsorId = null;
    } else {
      const matchedSponsor = await findActiveUserByIdentifier(rawDefault);
      if (!matchedSponsor) {
        throw new HttpError(400, "INVALID_DEFAULT_SPONSOR", "Default sponsor must match an active user account (by email, Telegram handle, referral code, or user ID).");
      }
      resolvedDefaultSponsorId = matchedSponsor.clerkUserId;
    }
  }

  await requireTelegramOnboardingSettings();
  const now = new Date();
  await db.transaction(async (tx) => {
    if (resolvedDefaultSponsorId) {
      await ensureReferralLink(tx, resolvedDefaultSponsorId);
    }
    await tx.update(telegramOnboardingSettings).set({
      onboardingEnabled: parsed.data.onboardingEnabled,
      telegramVerificationRequired: parsed.data.telegramVerificationRequired,
      accountConfirmationRequired: parsed.data.accountConfirmationRequired,
      existingUserPolicy: parsed.data.existingUserPolicy,
      officialGroupTitle: parsed.data.officialGroupTitle.trim(),
      officialGroupUrl,
      officialGroupChatId,
      botUsername,
      ...(parsed.data.companyTelegramHandle !== undefined ? { companyTelegramHandle } : {}),
      ...(parsed.data.qrCodeEnabled !== undefined ? { qrCodeEnabled: parsed.data.qrCodeEnabled } : {}),
      ...(resolvedDefaultSponsorId !== undefined ? { defaultSponsorUserId: resolvedDefaultSponsorId } : {}),
      welcomeHeadline: parsed.data.welcomeHeadline.trim(),
      welcomeMessage: parsed.data.welcomeMessage.trim(),
      instructions: parsed.data.instructions.trim(),
      updatedBy: admin.clerkUserId,
      updatedAt: now,
    }).where(eq(telegramOnboardingSettings.id, TELEGRAM_ONBOARDING_SETTINGS_ID));

    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: "telegram_onboarding_settings_updated",
      targetId: TELEGRAM_ONBOARDING_SETTINGS_ID,
    });
  });

  res.json(UpdateAdminTelegramOnboardingSettingsResponse.parse(await buildAdminSettingsResponse()));
});

router.get("/admin/telegram-onboarding/users", async (req, res): Promise<void> => {
  await requireAdmin(req);
  const parsed = ListAdminTelegramOnboardingUsersQueryParams.safeParse({
    status: typeof req.query.status === "string" ? req.query.status : undefined,
    search: typeof req.query.search === "string" ? req.query.search : undefined,
    page: typeof req.query.page === "string" ? Number(req.query.page) : undefined,
  });
  if (!parsed.success) {
    throw new HttpError(400, "INVALID_TELEGRAM_USER_FILTER", "Choose a valid onboarding status filter.");
  }

  const settings = await requireTelegramOnboardingSettings();
  const [users, states] = await Promise.all([
    db.select().from(appUsers).orderBy(desc(appUsers.createdAt)),
    db.select().from(userTelegramOnboarding),
  ]);
  const stateByUser = new Map(states.map((row) => [row.clerkUserId, row]));
  const search = parsed.data.search?.trim().toLowerCase() ?? "";
  const statusFilter = parsed.data.status ?? "all";

  const filtered = users
    .map((user) => {
      const state = stateByUser.get(user.clerkUserId) ?? null;
      const gateStatus = evaluateOnboardingGate(user, settings, state);
      const verificationStatus = state?.telegramVerificationStatus ?? "unverified";
      return { user, state, gateStatus, verificationStatus };
    })
    .filter(({ user, state, gateStatus, verificationStatus }) => {
      if (statusFilter !== "all") {
        if (statusFilter === "completed" && gateStatus !== "completed") return false;
        if (statusFilter === "grandfathered" && gateStatus !== "grandfathered") return false;
        if (statusFilter === "verified" && (verificationStatus !== "verified" || gateStatus === "completed")) return false;
        if (statusFilter === "pending" && verificationStatus !== "pending") return false;
        if (statusFilter === "unverified" && (verificationStatus !== "unverified" || gateStatus !== "required")) return false;
        if (statusFilter === "failed" && verificationStatus !== "failed") return false;
      }
      if (search) {
        const haystack = [
          user.clerkUserId,
          user.internalUserId,
          user.email ?? "",
          state?.telegramUsername ?? "",
          state?.telegramUserId ?? "",
        ].join(" ").toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });

  const page = parsed.data.page ?? 1;
  const start = (page - 1) * ADMIN_USERS_PAGE_SIZE;
  const slice = filtered.slice(start, start + ADMIN_USERS_PAGE_SIZE);
  const items = await Promise.all(slice.map(({ user, state }) => buildAdminUserItem(user, settings, state)));

  res.json(ListAdminTelegramOnboardingUsersResponse.parse({
    items,
    total: filtered.length,
    page,
    pageSize: ADMIN_USERS_PAGE_SIZE,
  }));
});

router.post("/admin/telegram-onboarding/users/:userId/recover", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const params = RecoverAdminTelegramOnboardingUserParams.safeParse(req.params);
  const parsed = RecoverAdminTelegramOnboardingUserBody.safeParse(req.body);
  if (!params.success) {
    throw new HttpError(404, "USER_NOT_FOUND", "User account not found.");
  }
  if (!parsed.success) {
    throw new HttpError(400, "INVALID_RECOVERY_REQUEST", "Choose a recovery action and enter an audit reason (at least 5 characters).");
  }

  const [targetUser] = await db.select().from(appUsers)
    .where(eq(appUsers.clerkUserId, params.data.userId))
    .limit(1);
  if (!targetUser) {
    throw new HttpError(404, "USER_NOT_FOUND", "User account not found.");
  }

  const settings = await requireTelegramOnboardingSettings();
  const now = new Date();
  const reason = parsed.data.reason.trim();
  const action = parsed.data.action;

  const updatedState = await db.transaction(async (tx) => {
    const [existing] = await tx.select().from(userTelegramOnboarding)
      .where(eq(userTelegramOnboarding.clerkUserId, targetUser.clerkUserId))
      .for("update")
      .limit(1);

    let saved: typeof userTelegramOnboarding.$inferSelect;
    await tx.update(telegramVerificationTokens)
      .set({ consumedAt: now })
      .where(and(
        eq(telegramVerificationTokens.clerkUserId, targetUser.clerkUserId),
        isNull(telegramVerificationTokens.consumedAt),
      ));
    if (action === "reset_onboarding") {
      const [row] = await tx.insert(userTelegramOnboarding).values({
        clerkUserId: targetUser.clerkUserId,
        telegramUserId: null,
        telegramUsername: null,
        normalizedTelegramUsername: null,
        telegramFirstName: null,
        telegramLastName: null,
        telegramVerificationStatus: "unverified",
        telegramVerifiedAt: null,
        telegramMembershipCheckedAt: null,
        telegramMembershipStatus: null,
        accountConfirmedAt: null,
        referralLinkActivatedAt: null,
        onboardingCompletedAt: null,
        grandfatheredAt: null,
        lastFailureReason: null,
        verificationAttemptsInWindow: 0,
        verificationWindowStartedAt: null,
        updatedAt: now,
      }).onConflictDoUpdate({
        target: userTelegramOnboarding.clerkUserId,
        set: {
          telegramUserId: null,
          telegramUsername: null,
          telegramFirstName: null,
          telegramLastName: null,
          telegramVerificationStatus: "unverified",
          telegramVerifiedAt: null,
          telegramMembershipCheckedAt: null,
          telegramMembershipStatus: null,
          accountConfirmedAt: null,
          referralLinkActivatedAt: null,
          onboardingCompletedAt: null,
          grandfatheredAt: null,
          lastFailureReason: null,
          verificationAttemptsInWindow: 0,
          verificationWindowStartedAt: null,
          updatedAt: now,
        },
      }).returning();
      saved = row;
    } else if (action === "unlink_telegram") {
      const [row] = await tx.insert(userTelegramOnboarding).values({
        clerkUserId: targetUser.clerkUserId,
        telegramUserId: null,
        telegramUsername: null,
        normalizedTelegramUsername: null,
        telegramFirstName: null,
        telegramLastName: null,
        telegramVerificationStatus: "revoked",
        telegramVerifiedAt: null,
        telegramMembershipCheckedAt: null,
        telegramMembershipStatus: null,
        accountConfirmedAt: null,
        referralLinkActivatedAt: null,
        onboardingCompletedAt: null,
        lastFailureReason: "Telegram account unlinked by Admin recovery.",
        updatedAt: now,
      }).onConflictDoUpdate({
        target: userTelegramOnboarding.clerkUserId,
        set: {
          telegramUserId: null,
          telegramUsername: null,
          telegramFirstName: null,
          telegramLastName: null,
          telegramVerificationStatus: "revoked",
          telegramVerifiedAt: null,
          telegramMembershipCheckedAt: null,
          telegramMembershipStatus: null,
          accountConfirmedAt: null,
          referralLinkActivatedAt: null,
          onboardingCompletedAt: null,
          lastFailureReason: "Telegram account unlinked by Admin recovery.",
          updatedAt: now,
        },
      }).returning();
      saved = row;
    } else {
      const [row] = await tx.insert(userTelegramOnboarding).values({
        clerkUserId: targetUser.clerkUserId,
        telegramVerificationStatus: existing?.telegramVerificationStatus ?? "unverified",
        grandfatheredAt: now,
        updatedAt: now,
      }).onConflictDoUpdate({
        target: userTelegramOnboarding.clerkUserId,
        set: {
          grandfatheredAt: now,
          updatedAt: now,
        },
      }).returning();
      saved = row;
    }

    await tx.insert(telegramOnboardingAuditLogs).values({
      targetUserId: targetUser.clerkUserId,
      actorUserId: admin.clerkUserId,
      action: `admin_${action}`,
      telegramUserId: existing?.telegramUserId ?? null,
      details: reason,
    });

    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: `telegram_onboarding_${action}`,
      targetId: targetUser.clerkUserId,
    });

    return saved;
  });

  res.json(RecoverAdminTelegramOnboardingUserResponse.parse(
    await buildAdminUserItem(targetUser, settings, updatedState),
  ));
});

router.post("/admin/telegram-onboarding/users/:userId/correct-identity", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const params = CorrectAdminUserTelegramIdentityParams.safeParse(req.params);
  const parsed = CorrectAdminUserTelegramIdentityBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "USER_NOT_FOUND", "User account not found.");
  if (!parsed.success) {
    throw new HttpError(400, "INVALID_IDENTITY_CORRECTION", "Provide a valid Telegram handle and an audit reason (at least 5 characters).");
  }

  const cleanUsername = normalizeTelegramHandle(parsed.data.telegramUsername);
  if (!cleanUsername) {
    throw new HttpError(400, "INVALID_TELEGRAM_HANDLE", "Enter a valid Telegram username (3–64 letters, numbers, or underscores).");
  }
  const normUsername = normalizedTelegramHandleKey(cleanUsername);
  const explicitTelegramUserId = parsed.data.telegramUserId === undefined
    ? undefined
    : (parsed.data.telegramUserId?.trim() || null);
  if (explicitTelegramUserId && !/^[0-9]{1,32}$/.test(explicitTelegramUserId)) {
    throw new HttpError(400, "INVALID_TELEGRAM_USER_ID", "Telegram User ID must be a positive numeric ID.");
  }

  const [targetUser] = await db.select().from(appUsers)
    .where(eq(appUsers.clerkUserId, params.data.userId))
    .limit(1);
  if (!targetUser) throw new HttpError(404, "USER_NOT_FOUND", "User account not found.");

  const settings = await requireTelegramOnboardingSettings();
  const now = new Date();
  const reason = parsed.data.reason.trim();

  const updatedState = await db.transaction(async (tx) => {
    const [existing] = await tx.select().from(userTelegramOnboarding)
      .where(eq(userTelegramOnboarding.clerkUserId, targetUser.clerkUserId))
      .for("update")
      .limit(1);

    const nextTelegramUserId = explicitTelegramUserId !== undefined
      ? explicitTelegramUserId
      : (existing?.telegramUserId ?? null);

    if (nextTelegramUserId) {
      const [conflict] = await tx.select({ clerkUserId: userTelegramOnboarding.clerkUserId })
        .from(userTelegramOnboarding)
        .where(eq(userTelegramOnboarding.telegramUserId, nextTelegramUserId))
        .limit(1);
      if (conflict && conflict.clerkUserId !== targetUser.clerkUserId) {
        throw new HttpError(409, "DUPLICATE_TELEGRAM_USER_ID", "That Telegram User ID is already linked to another account.");
      }
    }

    const [saved] = await tx.insert(userTelegramOnboarding).values({
      clerkUserId: targetUser.clerkUserId,
      telegramUserId: nextTelegramUserId,
      telegramUsername: cleanUsername,
      normalizedTelegramUsername: normUsername,
      telegramVerificationStatus: existing?.telegramVerificationStatus ?? "verified",
      telegramVerifiedAt: existing?.telegramVerifiedAt ?? now,
      updatedAt: now,
    }).onConflictDoUpdate({
      target: userTelegramOnboarding.clerkUserId,
      set: {
        telegramUserId: nextTelegramUserId,
        telegramUsername: cleanUsername,
        normalizedTelegramUsername: normUsername,
        updatedAt: now,
      },
    }).returning();

    const change = await recordTelegramHandleChange(tx, {
      clerkUserId: targetUser.clerkUserId,
      telegramUserId: nextTelegramUserId,
      newUsername: cleanUsername,
      changeSource: "admin_correction",
      changedByUserId: admin.clerkUserId,
      reason,
      now,
    });

    await tx.insert(telegramOnboardingAuditLogs).values({
      targetUserId: targetUser.clerkUserId,
      actorUserId: admin.clerkUserId,
      action: "admin_correct_telegram_identity",
      telegramUserId: nextTelegramUserId,
      details: change.previousUsername
        ? `Admin updated handle from @${change.previousUsername} to @${cleanUsername}. Reason: ${reason}`
        : `Admin set handle to @${cleanUsername}. Reason: ${reason}`,
    });

    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: "telegram_identity_corrected",
      targetId: targetUser.clerkUserId,
    });

    return saved;
  });

  res.json(CorrectAdminUserTelegramIdentityResponse.parse(
    await buildAdminUserItem(targetUser, settings, updatedState),
  ));
});

router.post("/admin/telegram-onboarding/users/:userId/correct-sponsor", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const params = CorrectAdminUserSponsorParams.safeParse(req.params);
  const parsed = CorrectAdminUserSponsorBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "USER_NOT_FOUND", "User account not found.");
  if (!parsed.success) {
    throw new HttpError(400, "INVALID_SPONSOR_CORRECTION", "Provide a valid sponsor identifier and an audit reason (at least 5 characters).");
  }

  const [targetUser] = await db.select().from(appUsers)
    .where(eq(appUsers.clerkUserId, params.data.userId))
    .limit(1);
  if (!targetUser) throw new HttpError(404, "USER_NOT_FOUND", "User account not found.");

  const newSponsor = await findActiveUserByIdentifier(parsed.data.sponsorIdentifier);
  if (!newSponsor) {
    throw new HttpError(404, "SPONSOR_NOT_FOUND", "No active sponsor account matched that email, Telegram handle, referral code, or user ID.");
  }

  const settings = await requireTelegramOnboardingSettings();
  const reason = parsed.data.reason.trim();

  await db.transaction(async (tx) => {
    if (await wouldCreateReferralCycle(tx, targetUser.clerkUserId, newSponsor.clerkUserId)) {
      throw new HttpError(409, "REFERRAL_CYCLE_FORBIDDEN", "Cannot assign a user as their own sponsor or create a referral loop.");
    }

    const [existingRel] = await tx.select().from(referralRelationships)
      .where(eq(referralRelationships.referredUserId, targetUser.clerkUserId))
      .for("update")
      .limit(1);

    const sponsorLink = await ensureReferralLink(tx, newSponsor.clerkUserId);
    const [sponsorTg] = await tx.select({ telegramUsername: userTelegramOnboarding.telegramUsername })
      .from(userTelegramOnboarding)
      .where(eq(userTelegramOnboarding.clerkUserId, newSponsor.clerkUserId))
      .limit(1);
    const codeUsed = sponsorTg?.telegramUsername
      ? `@${normalizeTelegramHandle(sponsorTg.telegramUsername)}`
      : sponsorLink.code;

    if (existingRel) {
      await tx.update(referralRelationships).set({
        referrerUserId: newSponsor.clerkUserId,
        referralCode: codeUsed,
      }).where(eq(referralRelationships.referredUserId, targetUser.clerkUserId));
    } else {
      await tx.insert(referralRelationships).values({
        referredUserId: targetUser.clerkUserId,
        referrerUserId: newSponsor.clerkUserId,
        referralCode: codeUsed,
      });
    }

    await tx.insert(referralSponsorAuditLogs).values({
      referredUserId: targetUser.clerkUserId,
      previousReferrerUserId: existingRel?.referrerUserId ?? null,
      newReferrerUserId: newSponsor.clerkUserId,
      referralCodeUsed: codeUsed,
      assignmentSource: "admin_correction",
      actorUserId: admin.clerkUserId,
      reason,
    });

    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: "referral_sponsor_corrected",
      targetId: targetUser.clerkUserId,
    });
  });

  res.json(CorrectAdminUserSponsorResponse.parse(
    await buildAdminUserItem(targetUser, settings),
  ));
});

router.get("/admin/referrals/audit", async (req, res): Promise<void> => {
  await requireAdmin(req);
  const [sponsorRows, handleRows, allUsers, allTg] = await Promise.all([
    db.select().from(referralSponsorAuditLogs)
      .orderBy(desc(referralSponsorAuditLogs.createdAt))
      .limit(50),
    db.select().from(userTelegramHandleHistory)
      .orderBy(desc(userTelegramHandleHistory.activeFrom))
      .limit(50),
    db.select({ clerkUserId: appUsers.clerkUserId, email: appUsers.email }).from(appUsers),
    db.select({ clerkUserId: userTelegramOnboarding.clerkUserId, telegramUsername: userTelegramOnboarding.telegramUsername })
      .from(userTelegramOnboarding),
  ]);

  const emailMap = new Map(allUsers.map((u) => [u.clerkUserId, u.email]));
  const tgMap = new Map(allTg.map((t) => [t.clerkUserId, t.telegramUsername]));
  const labelFor = (userId: string | null) => {
    if (!userId) return null;
    const handle = tgMap.get(userId);
    const email = emailMap.get(userId);
    if (handle && email) return `@${handle} (${email})`;
    if (handle) return `@${handle}`;
    return email ?? userId;
  };

  res.json(ListAdminReferralAuditResponse.parse({
    sponsorLogs: sponsorRows.map((row) => ({
      id: row.id,
      referredUserId: row.referredUserId,
      referredEmail: emailMap.get(row.referredUserId) ?? null,
      referredTelegramUsername: tgMap.get(row.referredUserId) ?? null,
      previousReferrerUserId: row.previousReferrerUserId,
      previousSponsorLabel: labelFor(row.previousReferrerUserId),
      newReferrerUserId: row.newReferrerUserId,
      newSponsorLabel: labelFor(row.newReferrerUserId),
      referralCodeUsed: row.referralCodeUsed,
      assignmentSource: row.assignmentSource,
      actorUserId: row.actorUserId,
      reason: row.reason,
      createdAt: row.createdAt.toISOString(),
    })),
    handleChanges: handleRows.map((row) => ({
      id: row.id,
      clerkUserId: row.clerkUserId,
      email: emailMap.get(row.clerkUserId) ?? null,
      telegramUsername: row.telegramUsername,
      telegramUserId: row.telegramUserId,
      changeSource: row.changeSource,
      changedByUserId: row.changedByUserId,
      reason: row.reason,
      activeFrom: row.activeFrom.toISOString(),
      activeUntil: row.activeUntil?.toISOString() ?? null,
    })),
  }));
});

export default router;
