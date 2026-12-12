import { Router, type IRouter } from "express";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { createHmac } from "node:crypto";
import {
  ListAccountWalletsResponse,
  SaveAccountWalletResponse,
  SaveAccountWalletBody,
  RequestWalletAddressChangeOtpBody,
  RequestWalletAddressChangeOtpResponse,
  VerifyWalletAddressChangeOtpBody,
  VerifyWalletAddressChangeOtpResponse,
  GetAccountProfileResponse,
  UpdateEmailPreferencesResponse,
  UpdateEmailPreferencesBody,
  StartTelegramHandleUpdateResponse,
  SyncTelegramHandleUpdateResponse,
} from "@workspace/api-zod";
import {
  appUsers,
  db,
  emailSettings,
  userWallets,
  walletAddressOtpChallenges,
  newsletterSubscribers,
  newsletterSubscriptionEvents,
  newsletterSuppressions,
  telegramOnboardingAuditLogs,
  telegramVerificationTokens,
  userTelegramHandleHistory,
  userTelegramOnboarding,
} from "@workspace/db";
import { getBlockchainNetwork } from "../lib/blockchain";
import { isValidWalletAddress, walletAddressIdentity, walletAddressesEqual } from "../lib/wallet-address";
import {
  checkTelegramGroupMembership,
  generateTelegramVerificationToken,
  getTelegramBotReadiness,
  normalizeBotUsername,
  requireCompletedOnboarding,
  requireTelegramOnboardingSettings,
  TELEGRAM_TOKEN_TTL_MS,
  TELEGRAM_VERIFY_MAX_ATTEMPTS,
  TELEGRAM_VERIFY_WINDOW_MS,
} from "../lib/telegram-onboarding";
import {
  normalizeTelegramHandle,
  normalizedTelegramHandleKey,
  recordTelegramHandleChange,
} from "../lib/referral-profile";
import { HttpError } from "../middlewares/errors";
import { generateEmailOtp, safeEqualHex } from "../lib/email-address";
import { sendWalletAddressChangeOtpEmail } from "../lib/email-delivery";
import { normalizeEmailAddress } from "../lib/email-address";
import { newsletterEmailHash, newsletterSecret } from "../lib/newsletter-security";
import { OTP_MAX_ATTEMPTS, OTP_MAX_REQUESTS } from "../lib/otp-policy";

const router: IRouter = Router();
const WALLET_OTP_LIFETIME_MS = 10 * 60 * 1000;
const WALLET_OTP_RESEND_MS = 60 * 1000;
const WALLET_OTP_WINDOW_MS = 15 * 60 * 1000;
const WALLET_OTP_COOLDOWN_MS = 15 * 60 * 1000;
const WALLET_OTP_MAX_REQUESTS = OTP_MAX_REQUESTS;
const WALLET_OTP_MAX_ATTEMPTS = OTP_MAX_ATTEMPTS;

function walletOtpSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new HttpError(503, "WALLET_VERIFICATION_UNAVAILABLE", "Email verification is not configured.");
  }
  return secret;
}

function walletOtpHash(secret: string, userId: string, networkId: string, address: string, code: string): string {
  return createHmac("sha256", secret)
    .update(`wallet-address-change:${userId}:${networkId}:${walletAddressIdentity(networkId, address)}:${code}`)
    .digest("hex");
}

function serializeWallet(wallet: typeof userWallets.$inferSelect) {
  const network = getBlockchainNetwork(wallet.networkId);
  if (!network) return null;
  return {
    id: wallet.id,
    networkId: network.id,
    networkName: network.name,
    address: wallet.address,
    createdAt: wallet.createdAt.toISOString(),
    updatedAt: wallet.updatedAt.toISOString(),
  };
}

function requireNetwork(networkId: string) {
  const network = getBlockchainNetwork(networkId);
  if (!network) throw new HttpError(404, "BLOCKCHAIN_NETWORK_NOT_FOUND", "That blockchain network is not supported.");
  return network;
}

async function buildAccountProfilePayload(user: typeof appUsers.$inferSelect) {
  if (!user.email || !user.emailVerifiedAt) {
    throw new HttpError(409, "VERIFIED_EMAIL_REQUIRED", "A verified email address is required.");
  }
  const [settings, onboarding, historyRows] = await Promise.all([
    requireTelegramOnboardingSettings(db),
    db.select().from(userTelegramOnboarding)
      .where(eq(userTelegramOnboarding.clerkUserId, user.clerkUserId))
      .limit(1)
      .then((rows) => rows[0] ?? null),
    db.select().from(userTelegramHandleHistory)
      .where(eq(userTelegramHandleHistory.clerkUserId, user.clerkUserId))
      .orderBy(desc(userTelegramHandleHistory.activeFrom))
      .limit(20),
  ]);
  return {
    email: user.email,
    emailVerifiedAt: user.emailVerifiedAt.toISOString(),
    marketingSubscribed: user.marketingSubscribed,
    registeredAt: user.createdAt.toISOString(),
    telegramUsername: onboarding?.telegramUsername ?? null,
    telegramUserId: onboarding?.telegramUserId ?? null,
    telegramVerificationStatus: onboarding?.telegramVerificationStatus ?? "unverified",
    telegramVerifiedAt: onboarding?.telegramVerifiedAt?.toISOString() ?? null,
    telegramHandleHistory: historyRows.map((row) => ({
      id: row.id,
      telegramUsername: row.telegramUsername,
      telegramUserId: row.telegramUserId,
      changeSource: row.changeSource,
      reason: row.reason,
      activeFrom: row.activeFrom.toISOString(),
      activeUntil: row.activeUntil?.toISOString() ?? null,
    })),
    telegramBotReadiness: getTelegramBotReadiness(settings),
  };
}

router.get("/account/profile", async (req, res): Promise<void> => {
  const user = await requireCompletedOnboarding(req);
  res.json(GetAccountProfileResponse.parse(await buildAccountProfilePayload(user)));
});

router.post("/account/telegram/update-start", async (req, res): Promise<void> => {
  const user = await requireCompletedOnboarding(req);
  const settings = await requireTelegramOnboardingSettings(db);
  const readiness = getTelegramBotReadiness(settings);
  if (!readiness.readyForLiveVerification) {
    throw new HttpError(
      503,
      "TELEGRAM_BOT_NOT_CONFIGURED",
      "Telegram identity verification is awaiting Admin bot configuration. Your current Telegram handle has not changed.",
    );
  }

  const now = new Date();
  const { rawToken, tokenHash, tokenHint } = generateTelegramVerificationToken();
  const expiresAt = new Date(now.getTime() + TELEGRAM_TOKEN_TTL_MS);

  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`telegram-start:${user.clerkUserId}`}))`);
    const [existing] = await tx.select().from(userTelegramOnboarding)
      .where(eq(userTelegramOnboarding.clerkUserId, user.clerkUserId))
      .for("update")
      .limit(1);

    const windowOpen = existing?.verificationWindowStartedAt
      && now.getTime() - existing.verificationWindowStartedAt.getTime() < TELEGRAM_VERIFY_WINDOW_MS;
    const attempts = windowOpen ? (existing?.verificationAttemptsInWindow ?? 0) : 0;
    if (attempts >= TELEGRAM_VERIFY_MAX_ATTEMPTS) {
      throw new HttpError(
        429,
        "TELEGRAM_VERIFICATION_RATE_LIMITED",
        "Too many Telegram verification attempts. Wait 15 minutes before trying again.",
      );
    }

    await tx.update(telegramVerificationTokens)
      .set({ consumedAt: now })
      .where(and(
        eq(telegramVerificationTokens.clerkUserId, user.clerkUserId),
        isNull(telegramVerificationTokens.consumedAt),
      ));

    await tx.insert(userTelegramOnboarding).values({
      clerkUserId: user.clerkUserId,
      telegramVerificationStatus: existing?.telegramVerificationStatus ?? "pending",
      verificationAttemptsInWindow: attempts + 1,
      verificationWindowStartedAt: windowOpen ? existing?.verificationWindowStartedAt ?? now : now,
      updatedAt: now,
    }).onConflictDoUpdate({
      target: userTelegramOnboarding.clerkUserId,
      set: {
        verificationAttemptsInWindow: attempts + 1,
        verificationWindowStartedAt: windowOpen ? existing?.verificationWindowStartedAt ?? now : now,
        updatedAt: now,
      },
    });

    await tx.insert(telegramVerificationTokens).values({
      clerkUserId: user.clerkUserId,
      tokenHash,
      expiresAt,
    });

    await tx.insert(telegramOnboardingAuditLogs).values({
      targetUserId: user.clerkUserId,
      actorUserId: user.clerkUserId,
      action: "telegram_handle_update_started",
      telegramUserId: existing?.telegramUserId ?? null,
      details: "User initiated verified Telegram handle update from profile.",
    });
  });

  const botUsername = normalizeBotUsername(settings.botUsername);
  res.json(StartTelegramHandleUpdateResponse.parse({
    botDeepLink: `https://t.me/${encodeURIComponent(botUsername)}?start=${encodeURIComponent(rawToken)}`,
    expiresAt: expiresAt.toISOString(),
    tokenHint,
  }));
});

router.post("/account/telegram/update-sync", async (req, res): Promise<void> => {
  const user = await requireCompletedOnboarding(req);
  const settings = await requireTelegramOnboardingSettings(db);
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim() ?? "";
  const chatId = settings.officialGroupChatId?.trim() ?? "";

  const [existing] = await db.select().from(userTelegramOnboarding)
    .where(eq(userTelegramOnboarding.clerkUserId, user.clerkUserId))
    .limit(1);

  if (existing?.telegramUserId && botToken && chatId) {
    const membership = await checkTelegramGroupMembership(botToken, chatId, existing.telegramUserId);
    if (!membership.ok) {
      throw new HttpError(503, "TELEGRAM_SYNC_UNAVAILABLE", membership.errorMessage ?? "Could not verify your Telegram handle right now.");
    }
    if (!membership.isMember) {
      throw new HttpError(409, "TELEGRAM_MEMBERSHIP_REQUIRED", "Join the official Telegram group before updating your verified Telegram handle.");
    }

    const now = new Date();
    const fetchedUsername = normalizeTelegramHandle(membership.telegramUser?.username) || null;
    if (fetchedUsername) {
      await db.transaction(async (tx) => {
        await tx.update(userTelegramOnboarding).set({
          telegramUsername: fetchedUsername,
          normalizedTelegramUsername: normalizedTelegramHandleKey(fetchedUsername),
          telegramFirstName: membership.telegramUser?.firstName ?? existing.telegramFirstName,
          telegramLastName: membership.telegramUser?.lastName ?? existing.telegramLastName,
          telegramMembershipCheckedAt: now,
          telegramMembershipStatus: membership.status,
          updatedAt: now,
        }).where(eq(userTelegramOnboarding.clerkUserId, user.clerkUserId));

        const change = await recordTelegramHandleChange(tx, {
          clerkUserId: user.clerkUserId,
          telegramUserId: existing.telegramUserId,
          newUsername: fetchedUsername,
          changeSource: "user_profile_update",
          changedByUserId: user.clerkUserId,
          reason: "Synced verified Telegram handle via Telegram Bot API.",
          now,
        });

        if (change.changed) {
          await tx.insert(telegramOnboardingAuditLogs).values({
            targetUserId: user.clerkUserId,
            actorUserId: user.clerkUserId,
            action: "telegram_handle_synced",
            telegramUserId: existing.telegramUserId,
            details: change.previousUsername
              ? `Synced Telegram handle from @${change.previousUsername} to @${fetchedUsername}.`
              : `Synced Telegram handle @${fetchedUsername}.`,
          });
        }
      });
    }
  }

  res.json(SyncTelegramHandleUpdateResponse.parse(await buildAccountProfilePayload(user)));
});

router.patch("/account/profile", async (req, res): Promise<void> => {
  const user = await requireCompletedOnboarding(req);
  const parsed = UpdateEmailPreferencesBody.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, "INVALID_EMAIL_PREFERENCES", "Choose a valid email preference.");
  }
  if (!user.email || !user.emailVerifiedAt) {
    throw new HttpError(409, "VERIFIED_EMAIL_REQUIRED", "A verified account email is required to update marketing preferences.");
  }
  const canonicalEmail = user.normalizedEmail || normalizeEmailAddress(user.email);
  const secret = newsletterSecret();
  const emailHash = newsletterEmailHash(secret, canonicalEmail);
  const updatedAt = new Date();
  const updated = await db.transaction(async (tx) => {
    const [saved] = await tx.update(appUsers).set({
      marketingSubscribed: parsed.data.marketingSubscribed,
      marketingSubscribedAt: parsed.data.marketingSubscribed ? updatedAt : null,
      updatedAt,
    }).where(eq(appUsers.clerkUserId, user.clerkUserId)).returning();
    if (!saved) return null;

    const [subscriber] = await tx.select().from(newsletterSubscribers)
      .where(eq(newsletterSubscribers.canonicalEmail, canonicalEmail))
      .for("update")
      .limit(1);
    if (parsed.data.marketingSubscribed) {
      await tx.delete(newsletterSuppressions).where(eq(newsletterSuppressions.canonicalEmailHash, emailHash));
      const confirmedAt = updatedAt;
      const confirmed = subscriber
        ? await tx.update(newsletterSubscribers).set({
          email: user.email!,
          status: "active",
          consentedAt: updatedAt,
          confirmedAt,
          confirmationVersion: subscriber.confirmationVersion + 1,
          confirmationExpiresAt: null,
          unsubscribedAt: null,
          updatedAt,
        }).where(eq(newsletterSubscribers.id, subscriber.id)).returning()
        : await tx.insert(newsletterSubscribers).values({
          email: user.email!,
          canonicalEmail,
          status: "active",
          consentedAt: updatedAt,
          confirmedAt,
          confirmationVersion: 1,
          confirmationExpiresAt: null,
          createdAt: updatedAt,
          updatedAt,
        }).returning();
      const confirmedSubscriber = confirmed[0];
      await tx.insert(newsletterSubscriptionEvents).values({
        subscriberId: confirmedSubscriber?.id ?? subscriber?.id ?? null,
        email: user.email!,
        canonicalEmailHash: emailHash,
        action: "confirmed",
        actorUserId: user.clerkUserId,
        createdAt: updatedAt,
      });
    } else {
      await tx.insert(newsletterSuppressions).values({
        canonicalEmailHash: emailHash,
        reason: "unsubscribed",
        createdAt: updatedAt,
      }).onConflictDoUpdate({
        target: newsletterSuppressions.canonicalEmailHash,
        set: { reason: "unsubscribed", createdAt: updatedAt },
      });
      if (subscriber) {
        await tx.update(newsletterSubscribers).set({
          status: "unsubscribed",
          unsubscribedAt: updatedAt,
          confirmationExpiresAt: null,
          updatedAt,
        }).where(eq(newsletterSubscribers.id, subscriber.id));
      }
      await tx.insert(newsletterSubscriptionEvents).values({
        subscriberId: subscriber?.id ?? null,
        email: user.email!,
        canonicalEmailHash: emailHash,
        action: "unsubscribed",
        actorUserId: user.clerkUserId,
        createdAt: updatedAt,
      });
    }
    return saved;
  });
  if (!updated) throw new HttpError(500, "PREFERENCES_UNAVAILABLE", "Your email preference could not be saved.");
  res.json(UpdateEmailPreferencesResponse.parse({
    marketingSubscribed: updated.marketingSubscribed,
    updatedAt: updated.updatedAt.toISOString(),
  }));
});

router.get("/account/wallets", async (req, res): Promise<void> => {
  const user = await requireCompletedOnboarding(req);
  const wallets = await db.select().from(userWallets)
    .where(eq(userWallets.clerkUserId, user.clerkUserId));
  res.json(ListAccountWalletsResponse.parse({
    items: wallets.map(serializeWallet).filter((wallet) => wallet !== null),
  }));
});

router.put("/account/wallets/:networkId", async (req, res): Promise<void> => {
  const user = await requireCompletedOnboarding(req);
  const network = requireNetwork(req.params.networkId);
  const parsed = SaveAccountWalletBody.safeParse(req.body);
  if (!parsed.success || !isValidWalletAddress(network.id, parsed.data.address)) {
    throw new HttpError(400, "INVALID_WALLET_ADDRESS", `Enter a valid ${network.name} wallet address.`);
  }

  const address = parsed.data.address.trim();
  const saved = await db.transaction(async (tx) => {
    const lockKey = `${user.clerkUserId}:${network.id}`;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`);
    const [existing] = await tx.select().from(userWallets)
      .where(and(
        eq(userWallets.clerkUserId, user.clerkUserId),
        eq(userWallets.networkId, network.id),
      ))
      .for("update")
      .limit(1);
    if (existing) {
      if (!walletAddressesEqual(network.id, existing.address, address)) {
        throw new HttpError(409, "WALLET_ADDRESS_CHANGE_VERIFICATION_REQUIRED", "Changing a saved address requires an email verification code.");
      }
      return existing;
    }

    const [created] = await tx.insert(userWallets).values({
      clerkUserId: user.clerkUserId,
      networkId: network.id,
      address,
    }).returning();
    if (!created) throw new HttpError(500, "WALLET_SAVE_FAILED", "The wallet address could not be saved.");
    return created;
  });
  const wallet = serializeWallet(saved);
  if (!wallet) throw new HttpError(500, "WALLET_NETWORK_UNAVAILABLE", "The wallet network is no longer available.");
  res.json(SaveAccountWalletResponse.parse({ wallet }));
});

router.post("/account/wallets/:networkId/change-otp", async (req, res): Promise<void> => {
  const user = await requireCompletedOnboarding(req);
  const network = requireNetwork(req.params.networkId);
  const parsed = RequestWalletAddressChangeOtpBody.safeParse(req.body);
  if (!parsed.success || !isValidWalletAddress(network.id, parsed.data.address)) {
    throw new HttpError(400, "INVALID_WALLET_ADDRESS", `Enter a valid ${network.name} wallet address.`);
  }
  if (!user.email || !user.emailVerifiedAt) {
    throw new HttpError(409, "VERIFIED_EMAIL_REQUIRED", "A verified account email is required to change a wallet address.");
  }

  const address = parsed.data.address.trim();
  const [currentWallet] = await db.select().from(userWallets)
    .where(and(
      eq(userWallets.clerkUserId, user.clerkUserId),
      eq(userWallets.networkId, network.id),
    ))
    .limit(1);
  if (!currentWallet) {
    throw new HttpError(409, "WALLET_ADDRESS_NOT_SET", "Connect and save an initial wallet address before requesting a change.");
  }
  if (walletAddressesEqual(network.id, currentWallet.address, address)) {
    throw new HttpError(409, "WALLET_ADDRESS_UNCHANGED", "This address is already saved for the selected network.");
  }

  const [settings] = await db.select().from(emailSettings).limit(1);
  const secret = walletOtpSecret();
  const now = new Date();
  const windowStartedAt = new Date(now.getTime() - WALLET_OTP_WINDOW_MS);
  const code = generateEmailOtp();
  const expiresAt = new Date(now.getTime() + WALLET_OTP_LIFETIME_MS);
  const resendAvailableAt = new Date(now.getTime() + WALLET_OTP_RESEND_MS);
  let challengeId = "";

  await db.transaction(async (tx) => {
    const lockKey = `${user.clerkUserId}:${network.id}:wallet-otp`;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`);
    const [challenge] = await tx.select().from(walletAddressOtpChallenges)
      .where(and(
        eq(walletAddressOtpChallenges.clerkUserId, user.clerkUserId),
        eq(walletAddressOtpChallenges.networkId, network.id),
      ))
      .for("update")
      .limit(1);

    if (challenge?.resendAvailableAt && challenge.resendAvailableAt > now && !challenge.consumedAt) {
      throw new HttpError(429, "WALLET_OTP_RATE_LIMITED", "Wait one minute before requesting another wallet verification code.");
    }
    if (challenge?.cooldownUntil && challenge.cooldownUntil > now) {
      throw new HttpError(429, "WALLET_OTP_RATE_LIMITED", "Too many wallet verification attempts were made. Try again after 15 minutes.");
    }
    const inActiveWindow = challenge && challenge.requestWindowStartedAt > windowStartedAt;
    if (inActiveWindow && challenge.requestCount >= WALLET_OTP_MAX_REQUESTS) {
      throw new HttpError(429, "WALLET_OTP_RATE_LIMITED", "Too many wallet verification codes were requested. Try again in 15 minutes.");
    }

    const requestCount = inActiveWindow ? challenge.requestCount + 1 : 1;
    const nextWindowStartedAt = inActiveWindow ? challenge.requestWindowStartedAt : now;
    const [savedChallenge] = await tx.insert(walletAddressOtpChallenges).values({
      clerkUserId: user.clerkUserId,
      networkId: network.id,
      pendingAddress: address,
      codeHash: walletOtpHash(secret, user.clerkUserId, network.id, address, code),
      failedAttempts: 0,
      requestCount,
      requestWindowStartedAt: nextWindowStartedAt,
      expiresAt,
      resendAvailableAt,
      cooldownUntil: null,
      consumedAt: null,
      createdAt: now,
    }).onConflictDoUpdate({
      target: [walletAddressOtpChallenges.clerkUserId, walletAddressOtpChallenges.networkId],
      set: {
        pendingAddress: address,
        codeHash: walletOtpHash(secret, user.clerkUserId, network.id, address, code),
        failedAttempts: 0,
        requestCount,
        requestWindowStartedAt: nextWindowStartedAt,
        expiresAt,
        resendAvailableAt,
        cooldownUntil: null,
        consumedAt: null,
        createdAt: now,
      },
    }).returning();
    if (!savedChallenge) throw new HttpError(500, "WALLET_OTP_UNAVAILABLE", "A wallet verification code could not be created.");
    challengeId = savedChallenge.id;
  });

  try {
    await sendWalletAddressChangeOtpEmail(settings, user.email, code, network.name, address);
  } catch {
    await db.update(walletAddressOtpChallenges).set({
      consumedAt: new Date(),
      expiresAt: new Date(),
    }).where(eq(walletAddressOtpChallenges.id, challengeId));
    throw new HttpError(503, "WALLET_VERIFICATION_UNAVAILABLE", "Email delivery failed. No wallet address was changed.");
  }

  res.json(RequestWalletAddressChangeOtpResponse.parse({
    message: `A verification code was sent to ${user.email}. Your saved address has not changed.`,
    expiresAt: expiresAt.toISOString(),
    resendAvailableAt: resendAvailableAt.toISOString(),
  }));
});

router.post("/account/wallets/:networkId/change-otp/verify", async (req, res): Promise<void> => {
  const user = await requireCompletedOnboarding(req);
  const network = requireNetwork(req.params.networkId);
  const parsed = VerifyWalletAddressChangeOtpBody.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, "INVALID_WALLET_OTP", "Enter the six-digit verification code from your email.");
  }
  const secret = walletOtpSecret();
  const now = new Date();
  const result = await db.transaction(async (tx) => {
    const lockKey = `${user.clerkUserId}:${network.id}:wallet-otp`;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`);
    const [challenge] = await tx.select().from(walletAddressOtpChallenges)
      .where(and(
        eq(walletAddressOtpChallenges.clerkUserId, user.clerkUserId),
        eq(walletAddressOtpChallenges.networkId, network.id),
      ))
      .for("update")
      .limit(1);

    if (!challenge || challenge.consumedAt || challenge.expiresAt <= now) {
      return { kind: "expired" as const };
    }
    if (challenge.cooldownUntil && challenge.cooldownUntil > now) {
      return { kind: "limited" as const };
    }
    if (challenge.failedAttempts >= WALLET_OTP_MAX_ATTEMPTS) {
      await tx.update(walletAddressOtpChallenges).set({
        cooldownUntil: new Date(now.getTime() + WALLET_OTP_COOLDOWN_MS),
      }).where(eq(walletAddressOtpChallenges.id, challenge.id));
      return { kind: "limited" as const };
    }

    const suppliedHash = walletOtpHash(secret, user.clerkUserId, network.id, challenge.pendingAddress, parsed.data.code);
    if (!safeEqualHex(challenge.codeHash, suppliedHash)) {
      const failedAttempts = challenge.failedAttempts + 1;
      await tx.update(walletAddressOtpChallenges).set({
        failedAttempts,
        cooldownUntil: failedAttempts >= WALLET_OTP_MAX_ATTEMPTS
          ? new Date(now.getTime() + WALLET_OTP_COOLDOWN_MS)
          : null,
      }).where(eq(walletAddressOtpChallenges.id, challenge.id));
      return { kind: failedAttempts >= WALLET_OTP_MAX_ATTEMPTS ? "limited" as const : "invalid" as const };
    }

    const [updated] = await tx.update(userWallets).set({
      address: challenge.pendingAddress,
      updatedAt: now,
    }).where(and(
      eq(userWallets.clerkUserId, user.clerkUserId),
      eq(userWallets.networkId, network.id),
    )).returning();
    if (!updated) return { kind: "wallet_missing" as const };
    await tx.update(walletAddressOtpChallenges).set({ consumedAt: now })
      .where(eq(walletAddressOtpChallenges.id, challenge.id));
    return { kind: "verified" as const, wallet: updated };
  });

  if (result.kind === "expired") {
    throw new HttpError(400, "WALLET_OTP_EXPIRED", "The verification code is invalid or expired. Request a new code.");
  }
  if (result.kind === "invalid") {
    throw new HttpError(400, "INVALID_WALLET_OTP", "The verification code is incorrect. Check it and try again.");
  }
  if (result.kind === "limited") {
    throw new HttpError(429, "WALLET_OTP_RATE_LIMITED", "Too many attempts were made. Request another code after 15 minutes.");
  }
  if (result.kind === "wallet_missing") {
    throw new HttpError(409, "WALLET_ADDRESS_NOT_SET", "The saved address was not found. Connect a wallet first.");
  }
  if (result.kind !== "verified") {
    throw new HttpError(500, "WALLET_OTP_UNAVAILABLE", "The wallet address change could not be verified.");
  }
  const wallet = serializeWallet(result.wallet);
  if (!wallet) throw new HttpError(500, "WALLET_NETWORK_UNAVAILABLE", "The wallet network is no longer available.");
  res.json(VerifyWalletAddressChangeOtpResponse.parse({ wallet }));
});

export default router;
