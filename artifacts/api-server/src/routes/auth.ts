import { randomUUID } from "node:crypto";
import { Router, type IRouter, type Request } from "express";
import { and, desc, eq, gt, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod/v4";
import { clerkClient, clerkMiddleware, getAuth } from "@clerk/express";
import { publishableKeyFromHost } from "@clerk/shared/keys";
import {
  appUsers,
  db,
  emailSettings,
  passwordResetOtpChallenges,
  signupEmailOtpChallenges,
  telegramOnboardingSettings,
  userTelegramOnboarding,
} from "@workspace/db";
import {
  CheckPanelAccessBody,
  CheckPanelAccessResponse,
} from "@workspace/api-zod";
import { HttpError } from "../middlewares/errors";
import { panelAccessForUser } from "../lib/panel-access";
import {
  ensureLegacyAppUserForPasswordReset,
  findVerifiedLegacyClerkAccount,
} from "../lib/legacy-clerk-account";
import {
  createAppSession,
  getRequestAuth,
  hashPassword,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  revokeAllUserSessions,
  revokeCurrentSession,
  verifyPassword,
} from "../lib/session-auth";
import {
  generateEmailOtp,
  hashEmailOtp,
  hashRateLimitKey,
  normalizeEmailAddress,
  safeEqualHex,
} from "../lib/email-address";
import {
  getEmailProviderStatus,
  sanitizeSmtpError,
  sendPasswordResetOtpEmail,
  smtpOptions,
} from "../lib/email-delivery";
import { isConfiguredSuperAdminEmail } from "../lib/super-admin-bootstrap";
import { attachReferralAttribution, ensureReferralLink } from "../lib/referral-profile";
import {
  countryNameFromCode,
  normalizeCountryCode,
  recordCommunityActivity,
} from "../lib/community-activity";
import { evaluateOnboardingGate } from "../lib/telegram-onboarding";
import { OTP_MAX_ATTEMPTS } from "../lib/otp-policy";
import { resolveGoogleAppAccount } from "../lib/google-auth-linking";
import { getClerkProxyHost } from "../middlewares/clerkProxyMiddleware";

const router: IRouter = Router();

const RESET_OTP_LIFETIME_MS = 10 * 60 * 1000;
const RESET_RESEND_COOLDOWN_MS = 60 * 1000;
const RESET_COOLDOWN_MS = 15 * 60 * 1000;

const RegisterBody = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`).max(MAX_PASSWORD_LENGTH),
  countryCode: z.string().trim().length(2),
  referralCode: z.string().trim().max(64).optional(),
  referralSource: z.enum(["referral_link", "user_edited"]).optional(),
});

const LoginBody = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
});

const PasswordResetRequestBody = z.object({
  email: z.string().trim().email().max(254),
});

const PasswordResetConfirmBody = z.object({
  email: z.string().trim().email().max(254),
  code: z.string().trim().regex(/^[0-9]{6}$/, "Enter the six-digit verification code."),
  newPassword: z.string().min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`).max(MAX_PASSWORD_LENGTH),
});

const GoogleExchangeBody = z.object({
  mode: z.enum(["signin", "signup"]),
  countryCode: z.string().trim().length(2).optional(),
  referralCode: z.string().trim().max(64).optional(),
  referralSource: z.enum(["referral_link", "user_edited"]).optional(),
});

const googleClerkMiddleware = clerkMiddleware((req) => ({
  publishableKey: publishableKeyFromHost(
    getClerkProxyHost(req) ?? req.hostname,
    process.env.CLERK_PUBLISHABLE_KEY,
  ),
}));

function serializeSessionUser(user: {
  clerkUserId: string;
  email: string | null;
  role: string;
  status: string;
  projectDeskAccess: boolean;
}) {
  return {
    id: user.clerkUserId,
    email: user.email ?? "",
    role: user.role,
    status: user.status,
    projectDeskAccess: user.projectDeskAccess,
  };
}

function sameOriginGoogleExchange(req: Request): boolean {
  const origin = req.get("origin");
  if (!origin) return false;
  try {
    const parsedOrigin = new URL(origin);
    const host = getClerkProxyHost(req)?.toLowerCase();
    const secureOrigin = parsedOrigin.protocol === "https:"
      || (parsedOrigin.protocol === "http:" && ["localhost", "127.0.0.1"].includes(parsedOrigin.hostname));
    return secureOrigin && parsedOrigin.host.toLowerCase() === host;
  } catch {
    return false;
  }
}

function resetSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new HttpError(503, "EMAIL_VERIFICATION_UNAVAILABLE", "Password reset email service is not configured.");
  }
  return secret;
}

router.get("/auth/session", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const { userId } = getRequestAuth(req);
  if (!userId) {
    res.json({ authenticated: false, user: null });
    return;
  }
  const [user] = await db.select({
    clerkUserId: appUsers.clerkUserId,
    email: appUsers.email,
    role: appUsers.role,
    status: appUsers.status,
    projectDeskAccess: appUsers.projectDeskAccess,
  }).from(appUsers)
    .where(eq(appUsers.clerkUserId, userId))
    .limit(1);

  if (!user || user.status !== "active") {
    res.json({ authenticated: false, user: null });
    return;
  }

  res.json({
    authenticated: true,
    user: serializeSessionUser(user),
  });
});

router.post("/auth/google/exchange", googleClerkMiddleware, async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  if (!sameOriginGoogleExchange(req)) {
    throw new HttpError(403, "ORIGIN_FORBIDDEN", "Google sign-in must finish on the Airdrop Launchpad website.");
  }

  const parsed = GoogleExchangeBody.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, "INVALID_GOOGLE_AUTH_REQUEST", "Restart Google sign-in and try again.");
  }

  const { userId } = getAuth(req);
  if (!userId) {
    throw new HttpError(401, "GOOGLE_AUTH_REQUIRED", "Complete Google sign-in before continuing.");
  }

  let clerkUser;
  try {
    clerkUser = await clerkClient.users.getUser(userId);
  } catch {
    throw new HttpError(503, "GOOGLE_AUTH_UNAVAILABLE", "Google sign-in could not be verified. Please try again.");
  }

  const primaryEmail = clerkUser.emailAddresses.find(
    (address) => address.id === clerkUser.primaryEmailAddressId,
  );
  if (!primaryEmail || primaryEmail.verification?.status !== "verified") {
    throw new HttpError(403, "GOOGLE_EMAIL_UNVERIFIED", "Google must provide a verified email address.");
  }

  let normalizedEmail: string;
  try {
    normalizedEmail = normalizeEmailAddress(primaryEmail.emailAddress);
  } catch {
    throw new HttpError(403, "GOOGLE_EMAIL_UNVERIFIED", "Google must provide a valid verified email address.");
  }
  const verifiedGoogleEmail = clerkUser.externalAccounts.some((account) => {
    if (account.provider !== "google" || account.verification?.status !== "verified") return false;
    try {
      return normalizeEmailAddress(account.emailAddress) === normalizedEmail;
    } catch {
      return false;
    }
  });
  if (!verifiedGoogleEmail) {
    throw new HttpError(403, "GOOGLE_PROVIDER_REQUIRED", "Continue with a verified Google account.");
  }

  const result = await resolveGoogleAppAccount({
    clerkUserId: clerkUser.id,
    email: primaryEmail.emailAddress,
    mode: parsed.data.mode,
    countryCode: parsed.data.countryCode,
    referralCode: parsed.data.referralCode,
    referralSource: parsed.data.referralSource,
    verifiedAt: new Date(),
  });
  await createAppSession(req, res, result.user.clerkUserId);
  res.status(result.created ? 201 : 200).json({
    user: serializeSessionUser(result.user),
    referralAttribution: result.referralAttribution,
  });
});

router.post("/auth/register", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const parsed = RegisterBody.safeParse(req.body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message ?? "Check your registration details and try again.";
    res.status(400).json({
      error: {
        code: "INVALID_REGISTRATION",
        message: firstIssue,
        requestId: String(req.id),
      },
    });
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  const normalizedEmail = normalizeEmailAddress(email);
  const normalizedCountryCode = normalizeCountryCode(parsed.data.countryCode);
  const countryName = countryNameFromCode(normalizedCountryCode);
  if (!countryName || !normalizedCountryCode) {
    throw new HttpError(400, "INVALID_COUNTRY", "Choose a valid country.");
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const now = new Date();
  const newUserId = `local_${randomUUID()}`;

  const result = await db.transaction(async (tx) => {
    const [existing] = await tx.select({ clerkUserId: appUsers.clerkUserId })
      .from(appUsers)
      .where(eq(appUsers.normalizedEmail, normalizedEmail))
      .limit(1);
    if (existing) {
      throw new HttpError(409, "EMAIL_ALREADY_REGISTERED", "An account already exists for this email. Sign in instead.");
    }

    const [challenge] = await tx.select().from(signupEmailOtpChallenges)
      .where(and(
        eq(signupEmailOtpChallenges.normalizedEmail, normalizedEmail),
        isNotNull(signupEmailOtpChallenges.verifiedAt),
        isNull(signupEmailOtpChallenges.consumedAt),
        gt(signupEmailOtpChallenges.expiresAt, now),
      ))
      .orderBy(desc(signupEmailOtpChallenges.createdAt))
      .for("update")
      .limit(1);

    if (!challenge) {
      throw new HttpError(403, "SIGNUP_EMAIL_OTP_REQUIRED", "Complete email verification before creating your account.");
    }

    const [registered] = await tx.insert(appUsers).values({
      clerkUserId: newUserId,
      email,
      normalizedEmail,
      passwordHash,
      emailVerifiedAt: challenge.verifiedAt ?? now,
      countryName,
      countryCode: normalizedCountryCode,
      role: isConfiguredSuperAdminEmail(normalizedEmail) ? "super_admin" : "user",
    }).onConflictDoNothing().returning();

    if (!registered) {
      throw new HttpError(409, "EMAIL_ALREADY_REGISTERED", "An account already exists for this email. Sign in instead.");
    }

    await recordCommunityActivity(tx, {
      actorUserId: registered.clerkUserId,
      countryName,
      countryCode: normalizedCountryCode,
      eventType: "user_joined",
      campaignId: null,
      campaignName: null,
      tokenSymbol: null,
      amount: null,
    });

    const referralAttribution = await attachReferralAttribution(
      tx,
      registered.clerkUserId,
      parsed.data.referralCode,
      parsed.data.referralSource,
    );

    const [onboardingSettings] = await tx.select().from(telegramOnboardingSettings)
      .where(eq(telegramOnboardingSettings.id, "primary"))
      .limit(1);
    const [onboardingState] = await tx.select().from(userTelegramOnboarding)
      .where(eq(userTelegramOnboarding.clerkUserId, registered.clerkUserId))
      .limit(1);
    if (evaluateOnboardingGate(registered, onboardingSettings ?? null, onboardingState ?? null) !== "required") {
      await ensureReferralLink(tx, registered.clerkUserId);
    }

    await tx.update(signupEmailOtpChallenges)
      .set({ consumedAt: now })
      .where(eq(signupEmailOtpChallenges.id, challenge.id));

    return { user: registered, referralAttribution };
  });

  await createAppSession(req, res, result.user.clerkUserId);
  res.status(201).json({
    user: serializeSessionUser(result.user),
    referralAttribution: result.referralAttribution,
  });
});

router.post("/auth/login", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const parsed = LoginBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: {
        code: "INVALID_CREDENTIALS",
        message: "Enter your email address and password.",
        requestId: String(req.id),
      },
    });
    return;
  }

  const normalizedEmail = normalizeEmailAddress(parsed.data.email);
  const [user] = await db.select().from(appUsers)
    .where(eq(appUsers.normalizedEmail, normalizedEmail))
    .limit(1);

  if (!user || !user.passwordHash) {
    res.status(401).json({
      error: {
        code: "INVALID_CREDENTIALS",
        message: user && !user.passwordHash
          ? "No password is set for this account yet. Use Forgot password to create a password."
          : "Invalid email address or password.",
        requestId: String(req.id),
      },
    });
    return;
  }

  const valid = await verifyPassword(parsed.data.password, user.passwordHash);
  if (!valid) {
    res.status(401).json({
      error: {
        code: "INVALID_CREDENTIALS",
        message: "Invalid email address or password.",
        requestId: String(req.id),
      },
    });
    return;
  }

  if (user.status !== "active") {
    throw new HttpError(403, "ACCOUNT_UNAVAILABLE", "This account is currently suspended.");
  }

  await createAppSession(req, res, user.clerkUserId);
  res.json({
    user: serializeSessionUser(user),
  });
});

router.post("/auth/logout", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  await revokeCurrentSession(req, res);
  res.json({ ok: true });
});

router.post("/auth/password-reset/request", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const parsed = PasswordResetRequestBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: {
        code: "INVALID_EMAIL",
        message: "Enter a valid email address.",
        requestId: String(req.id),
      },
    });
    return;
  }

  const secret = resetSecret();
  try { smtpOptions(); } catch {
    throw new HttpError(503, "EMAIL_VERIFICATION_UNAVAILABLE", "Email delivery is not configured.");
  }

  const email = parsed.data.email.trim().toLowerCase();
  const normalizedEmail = normalizeEmailAddress(email);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + RESET_OTP_LIFETIME_MS);
  const resendAvailableAt = new Date(now.getTime() + RESET_RESEND_COOLDOWN_MS);
  const ipHash = hashRateLimitKey(secret, req.ip ?? "unknown");
  const code = generateEmailOtp();
  const codeHash = hashEmailOtp(secret, normalizedEmail, code);

  const [settings] = await db.select().from(emailSettings).limit(1);
  let [user] = await db.select({ clerkUserId: appUsers.clerkUserId, status: appUsers.status })
    .from(appUsers)
    .where(eq(appUsers.normalizedEmail, normalizedEmail))
    .limit(1);

  if (!user) {
    let legacy;
    try {
      legacy = await findVerifiedLegacyClerkAccount(email, normalizedEmail);
    } catch {
      throw new HttpError(503, "ACCOUNT_RECOVERY_UNAVAILABLE", "Account recovery is temporarily unavailable. Please try again later.");
    }
    if (legacy) {
      const recoveredAccount = await ensureLegacyAppUserForPasswordReset(legacy, normalizedEmail);
      if (recoveredAccount) user = {
        clerkUserId: recoveredAccount.clerkUserId,
        status: recoveredAccount.status,
      };
    }
  }

  let challengeId: string | undefined;
  if (user && user.status === "active") {
    const [existingChallenge] = await db.select().from(passwordResetOtpChallenges)
      .where(eq(passwordResetOtpChallenges.normalizedEmail, normalizedEmail))
      .limit(1);
    if (existingChallenge && existingChallenge.createdAt.getTime() > now.getTime() - RESET_RESEND_COOLDOWN_MS) {
      throw new HttpError(429, "EMAIL_VERIFICATION_RATE_LIMITED", "Wait one minute before requesting another reset code.");
    }
    if (existingChallenge?.cooldownUntil && existingChallenge.cooldownUntil > now) {
      throw new HttpError(429, "EMAIL_VERIFICATION_RATE_LIMITED", "Too many attempts. Try again in 15 minutes.");
    }
    const [saved] = await db.insert(passwordResetOtpChallenges).values({
      email,
      normalizedEmail,
      codeHash,
      requesterIpHash: ipHash,
      failedAttempts: 0,
      expiresAt,
    }).onConflictDoUpdate({
      target: passwordResetOtpChallenges.normalizedEmail,
      set: {
        email,
        codeHash,
        requesterIpHash: ipHash,
        failedAttempts: 0,
        expiresAt,
        cooldownUntil: null,
        consumedAt: null,
        createdAt: now,
      },
    }).returning({ id: passwordResetOtpChallenges.id });
    challengeId = saved?.id;
  }

  const provider = await getEmailProviderStatus(settings);
  if (!provider.authenticated) {
    if (challengeId) {
      await db.delete(passwordResetOtpChallenges).where(and(
        eq(passwordResetOtpChallenges.id, challengeId),
        eq(passwordResetOtpChallenges.codeHash, codeHash),
      ));
    }
    throw new HttpError(503, "EMAIL_VERIFICATION_UNAVAILABLE", "Email delivery is temporarily unavailable. Please try again later.");
  }

  if (challengeId) {
    try {
      await sendPasswordResetOtpEmail(settings, email, code);
    } catch (error) {
      await db.delete(passwordResetOtpChallenges).where(and(
        eq(passwordResetOtpChallenges.id, challengeId),
        eq(passwordResetOtpChallenges.codeHash, codeHash),
      ));
      req.log.warn({ category: sanitizeSmtpError(error).category }, "Password reset email delivery was not accepted");
    }
  }

  res.status(202).json({
    message: "If an account exists for this email, a six-digit reset code has been sent.",
    expiresAt: expiresAt.toISOString(),
    resendAvailableAt: resendAvailableAt.toISOString(),
  });
});

router.post("/auth/password-reset/confirm", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const parsed = PasswordResetConfirmBody.safeParse(req.body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message ?? "Enter your email, six-digit code, and a new password.";
    res.status(400).json({
      error: {
        code: "INVALID_RESET_REQUEST",
        message: firstIssue,
        requestId: String(req.id),
      },
    });
    return;
  }

  const secret = resetSecret();
  const normalizedEmail = normalizeEmailAddress(parsed.data.email);
  const now = new Date();
  const newPasswordHash = await hashPassword(parsed.data.newPassword);

  const userId = await db.transaction(async (tx) => {
    const [challenge] = await tx.select().from(passwordResetOtpChallenges)
      .where(eq(passwordResetOtpChallenges.normalizedEmail, normalizedEmail))
      .for("update")
      .limit(1);

    if (!challenge || challenge.expiresAt <= now || challenge.consumedAt) {
      throw new HttpError(400, "INVALID_EMAIL_CODE", "The reset code is invalid or expired.");
    }
    if (challenge.cooldownUntil && challenge.cooldownUntil > now) {
      throw new HttpError(429, "EMAIL_VERIFICATION_RATE_LIMITED", "Too many attempts. Try again in 15 minutes.");
    }
    if (challenge.failedAttempts >= OTP_MAX_ATTEMPTS) {
      throw new HttpError(429, "EMAIL_VERIFICATION_RATE_LIMITED", "Too many attempts. Try again in 15 minutes.");
    }

    const suppliedHash = hashEmailOtp(secret, normalizedEmail, parsed.data.code);
    if (!safeEqualHex(challenge.codeHash, suppliedHash)) {
      const failedAttempts = challenge.failedAttempts + 1;
      await tx.update(passwordResetOtpChallenges).set({
        failedAttempts,
        cooldownUntil: failedAttempts >= OTP_MAX_ATTEMPTS ? new Date(now.getTime() + RESET_COOLDOWN_MS) : null,
      }).where(eq(passwordResetOtpChallenges.id, challenge.id));
      throw new HttpError(400, "INVALID_EMAIL_CODE", "The reset code is invalid or expired.");
    }

    const [user] = await tx.select({ clerkUserId: appUsers.clerkUserId, status: appUsers.status })
      .from(appUsers)
      .where(eq(appUsers.normalizedEmail, normalizedEmail))
      .limit(1);

    if (!user || user.status !== "active") {
      throw new HttpError(400, "INVALID_EMAIL_CODE", "The reset code is invalid or expired.");
    }

    await tx.update(appUsers)
      .set({ passwordHash: newPasswordHash })
      .where(eq(appUsers.clerkUserId, user.clerkUserId));

    await tx.update(passwordResetOtpChallenges)
      .set({ consumedAt: now })
      .where(eq(passwordResetOtpChallenges.id, challenge.id));

    return user.clerkUserId;
  });

  await revokeAllUserSessions(userId);
  res.json({
    ok: true,
    message: "Your password has been updated. You can now sign in.",
  });
});

router.post("/auth/panel-access", async (req, res): Promise<void> => {
  const { userId } = getRequestAuth(req);
  if (!userId) {
    res.status(401).json({
      error: {
        code: "AUTHENTICATION_REQUIRED",
        message: "Sign in before opening a panel.",
        requestId: String(req.id),
      },
    });
    return;
  }

  const parsed = CheckPanelAccessBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: {
        code: "INVALID_PANEL",
        message: "Choose a valid panel.",
        requestId: String(req.id),
      },
    });
    return;
  }

  const [appUser] = await db.select().from(appUsers)
    .where(eq(appUsers.clerkUserId, userId))
    .limit(1);
  if (!appUser) {
    res.status(401).json({
      error: {
        code: "ACCOUNT_UNAVAILABLE",
        message: "Sign in with your email and password before opening a panel.",
        requestId: String(req.id),
      },
    });
    return;
  }
  const [onboardingSettings] = await db.select().from(telegramOnboardingSettings)
    .where(eq(telegramOnboardingSettings.id, "primary"))
    .limit(1);
  const [onboardingState] = await db.select().from(userTelegramOnboarding)
    .where(eq(userTelegramOnboarding.clerkUserId, appUser.clerkUserId))
    .limit(1);
  if (evaluateOnboardingGate(appUser, onboardingSettings ?? null, onboardingState ?? null) !== "required") {
    await db.transaction((tx) => ensureReferralLink(tx, appUser.clerkUserId));
  }

  if (appUser.status !== "active" || !panelAccessForUser(appUser, parsed.data.panel)) {
    res.status(403).json({
      error: {
        code: "PANEL_ACCESS_DENIED",
        message: "This account does not have access to the selected panel.",
        requestId: String(req.id),
      },
    });
    return;
  }

  res.json(CheckPanelAccessResponse.parse({
    panel: parsed.data.panel,
    role: appUser.role,
    status: appUser.status,
    allowed: true,
    referralAttribution: "none",
  }));
});

export default router;
