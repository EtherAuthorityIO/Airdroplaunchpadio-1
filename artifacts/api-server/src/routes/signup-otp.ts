import { Router, type IRouter } from "express";
import { and, count, eq, gt, sql } from "drizzle-orm";
import {
  RequestSignupEmailOtpBody,
  RequestSignupEmailOtpResponse,
  VerifySignupEmailOtpBody,
  VerifySignupEmailOtpResponse,
} from "@workspace/api-zod";
import {
  appUsers,
  db,
  emailSettings,
  signupEmailOtpChallenges,
  signupEmailOtpRateEvents,
} from "@workspace/db";
import { HttpError } from "../middlewares/errors";
import {
  generateEmailOtp,
  hashEmailOtp,
  hashRateLimitKey,
  normalizeEmailAddress,
  safeEqualHex,
} from "../lib/email-address";
import { getEmailProviderStatus, sendSignupOtpEmail, sanitizeSmtpError, smtpOptions } from "../lib/email-delivery";
import { OTP_IP_MAX_EVENTS, OTP_MAX_ATTEMPTS, OTP_MAX_REQUESTS } from "../lib/otp-policy";

const router: IRouter = Router();
const RATE_WINDOW_MS = 15 * 60 * 1000;
const OTP_LIFETIME_MS = 10 * 60 * 1000;
const REGISTRATION_HANDOFF_MS = 30 * 60 * 1000;
const OTP_COOLDOWN_MS = 15 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;

router.use("/auth/signup-email-otp", (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

function otpSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new HttpError(503, "EMAIL_VERIFICATION_UNAVAILABLE", "Email verification is not configured.");
  }
  return secret;
}

function rateKeys(email: string, ip: string, secret: string) {
  const normalizedEmail = normalizeEmailAddress(email);
  return {
    normalizedEmail,
    accountKeyHash: hashRateLimitKey(secret, normalizedEmail),
    ipHash: hashRateLimitKey(secret, ip || "unknown"),
  };
}

async function checkIpLimit(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], ipHash: string, now: Date) {
  const [result] = await tx.select({ total: count() }).from(signupEmailOtpRateEvents)
    .where(and(
      eq(signupEmailOtpRateEvents.ipHash, ipHash),
      gt(signupEmailOtpRateEvents.createdAt, new Date(now.getTime() - RATE_WINDOW_MS)),
    ));
  if (Number(result?.total ?? 0) >= OTP_IP_MAX_EVENTS) {
    throw new HttpError(429, "EMAIL_VERIFICATION_RATE_LIMITED", "Try again in 15 minutes.");
  }
}

router.post("/auth/signup-email-otp", async (req, res): Promise<void> => {
  const parsed = RequestSignupEmailOtpBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: { code: "INVALID_EMAIL", message: "Enter a valid email address.", requestId: String(req.id) },
    });
    return;
  }

  const secret = otpSecret();
  try { smtpOptions(); } catch {
    throw new HttpError(503, "EMAIL_VERIFICATION_UNAVAILABLE", "Email verification is not configured.");
  }
  const now = new Date();
  const keys = rateKeys(parsed.data.email, req.ip ?? "", secret);
  const code = generateEmailOtp();
  const expiresAt = new Date(now.getTime() + OTP_LIFETIME_MS);
  const resendAvailableAt = new Date(now.getTime() + RESEND_COOLDOWN_MS);
  let challengeId: string | undefined;
  const [settings] = await db.select().from(emailSettings).limit(1);
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${keys.ipHash}))`);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${keys.accountKeyHash}))`);
    await checkIpLimit(tx, keys.ipHash, now);
    const [result] = await tx.select({ total: count() }).from(signupEmailOtpRateEvents)
      .where(and(
        eq(signupEmailOtpRateEvents.accountKeyHash, keys.accountKeyHash),
        eq(signupEmailOtpRateEvents.kind, "request"),
        gt(signupEmailOtpRateEvents.createdAt, new Date(now.getTime() - RATE_WINDOW_MS)),
      ));
    if (Number(result?.total ?? 0) >= OTP_MAX_REQUESTS) {
      throw new HttpError(429, "EMAIL_VERIFICATION_RATE_LIMITED", "You have requested 10 codes within 15 minutes. Try again after the request window resets.");
    }
    const [recentRequest] = await tx.select({ id: signupEmailOtpRateEvents.id }).from(signupEmailOtpRateEvents)
      .where(and(
        eq(signupEmailOtpRateEvents.accountKeyHash, keys.accountKeyHash),
        eq(signupEmailOtpRateEvents.kind, "request"),
        gt(signupEmailOtpRateEvents.createdAt, new Date(now.getTime() - RESEND_COOLDOWN_MS)),
      )).limit(1);
    if (recentRequest) {
      throw new HttpError(429, "EMAIL_VERIFICATION_RATE_LIMITED", "Wait one minute before requesting another verification code.");
    }
    const [failedResult] = await tx.select({ total: count() }).from(signupEmailOtpRateEvents)
      .where(and(
        eq(signupEmailOtpRateEvents.accountKeyHash, keys.accountKeyHash),
        eq(signupEmailOtpRateEvents.kind, "failed_verify"),
        gt(signupEmailOtpRateEvents.createdAt, new Date(now.getTime() - RATE_WINDOW_MS)),
      ));
    const [activeCooldown] = await tx.select({ id: signupEmailOtpChallenges.id })
      .from(signupEmailOtpChallenges)
      .where(and(
        eq(signupEmailOtpChallenges.normalizedEmail, keys.normalizedEmail),
        gt(signupEmailOtpChallenges.cooldownUntil, now),
      ))
      .limit(1);
    if (Number(failedResult?.total ?? 0) >= OTP_MAX_ATTEMPTS || activeCooldown) {
      throw new HttpError(429, "EMAIL_VERIFICATION_RATE_LIMITED", "Try again in 15 minutes.");
    }
    await tx.insert(signupEmailOtpRateEvents).values({
      accountKeyHash: keys.accountKeyHash,
      ipHash: keys.ipHash,
      kind: "request",
    });
    const [registered] = await tx.select({ clerkUserId: appUsers.clerkUserId }).from(appUsers)
      .where(eq(appUsers.normalizedEmail, keys.normalizedEmail)).limit(1);
    if (registered) return;
    const [saved] = await tx.insert(signupEmailOtpChallenges).values({
    email: parsed.data.email.trim().toLowerCase(),
    normalizedEmail: keys.normalizedEmail,
    codeHash: hashEmailOtp(secret, keys.normalizedEmail, code),
    requesterIpHash: keys.ipHash,
    failedAttempts: 0,
    expiresAt,
  }).onConflictDoUpdate({
    target: signupEmailOtpChallenges.normalizedEmail,
    set: {
      email: parsed.data.email.trim().toLowerCase(),
      codeHash: hashEmailOtp(secret, keys.normalizedEmail, code),
      requesterIpHash: keys.ipHash,
      failedAttempts: 0,
      expiresAt,
      cooldownUntil: null,
      verifiedAt: null,
      consumedAt: null,
      createdAt: now,
    },
    }).returning({ id: signupEmailOtpChallenges.id });
    challengeId = saved?.id;
  });
  const invalidatePendingChallenge = async () => {
    if (challengeId) {
      // Upserts keep the row ID: match the hash too, so a slow failed send cannot delete a newer code.
      await db.delete(signupEmailOtpChallenges).where(and(
        eq(signupEmailOtpChallenges.id, challengeId),
        eq(signupEmailOtpChallenges.codeHash, hashEmailOtp(secret, keys.normalizedEmail, code)),
      ));
    }
  };
  // Check global transport failures for every address, including existing accounts,
  // without holding database/advisory locks during SMTP network operations.
  const provider = await getEmailProviderStatus(settings);
  if (!provider.authenticated) {
    await invalidatePendingChallenge();
    throw new HttpError(503, "EMAIL_VERIFICATION_UNAVAILABLE", "Email delivery is temporarily unavailable. Please try again later.");
  }
  if (challengeId) {
    try {
      await sendSignupOtpEmail(settings, parsed.data.email.trim().toLowerCase(), code);
    } catch (error) {
      await invalidatePendingChallenge();
      req.log.warn({ category: sanitizeSmtpError(error).category }, "Signup email delivery was not accepted");
    }
  }
  // Do not reveal account existence or recipient-specific SMTP rejection here.
  res.status(202).json(RequestSignupEmailOtpResponse.parse({
    message: "If this address can be registered, a verification code will be sent. Check your inbox and spam folder.",
    expiresAt: expiresAt.toISOString(),
    resendAvailableAt: resendAvailableAt.toISOString(),
  }));
});

router.post("/auth/signup-email-otp/verify", async (req, res): Promise<void> => {
  const parsed = VerifySignupEmailOtpBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: { code: "INVALID_EMAIL_CODE", message: "Enter the email and six-digit code.", requestId: String(req.id) },
    });
    return;
  }

  const secret = otpSecret();
  const now = new Date();
  const keys = rateKeys(parsed.data.email, req.ip ?? "", secret);
  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${keys.ipHash}))`);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${keys.accountKeyHash}))`);
    await checkIpLimit(tx, keys.ipHash, now);
    const [recentFailures] = await tx.select({ total: count() }).from(signupEmailOtpRateEvents)
      .where(and(
        eq(signupEmailOtpRateEvents.accountKeyHash, keys.accountKeyHash),
        eq(signupEmailOtpRateEvents.kind, "failed_verify"),
        gt(signupEmailOtpRateEvents.createdAt, new Date(now.getTime() - RATE_WINDOW_MS)),
      ));
    if (Number(recentFailures?.total ?? 0) >= OTP_MAX_ATTEMPTS) {
      return { verified: false, limited: true };
    }
    const [challenge] = await tx.select().from(signupEmailOtpChallenges)
      .where(eq(signupEmailOtpChallenges.normalizedEmail, keys.normalizedEmail))
      .for("update")
      .limit(1);
    if (!challenge || challenge.expiresAt <= now || challenge.consumedAt || challenge.verifiedAt) {
      await tx.insert(signupEmailOtpRateEvents).values({
        accountKeyHash: keys.accountKeyHash,
        ipHash: keys.ipHash,
        kind: "failed_verify",
      });
      return { verified: false, limited: false };
    }
    if (challenge.cooldownUntil && challenge.cooldownUntil > now) {
      return { verified: false, limited: true };
    }
    if (challenge.failedAttempts >= OTP_MAX_ATTEMPTS) return { verified: false, limited: true };

    const suppliedHash = hashEmailOtp(secret, keys.normalizedEmail, parsed.data.code);
    if (!safeEqualHex(challenge.codeHash, suppliedHash)) {
      const failedAttempts = challenge.failedAttempts + 1;
      await tx.update(signupEmailOtpChallenges).set({
        failedAttempts,
        cooldownUntil: failedAttempts >= OTP_MAX_ATTEMPTS ? new Date(now.getTime() + OTP_COOLDOWN_MS) : null,
      }).where(eq(signupEmailOtpChallenges.id, challenge.id));
      await tx.insert(signupEmailOtpRateEvents).values({
        accountKeyHash: keys.accountKeyHash,
        ipHash: keys.ipHash,
        kind: "failed_verify",
      });
      const [ipAttempts] = await tx.select({ total: count() }).from(signupEmailOtpRateEvents)
        .where(and(
          eq(signupEmailOtpRateEvents.ipHash, keys.ipHash),
          gt(signupEmailOtpRateEvents.createdAt, new Date(now.getTime() - RATE_WINDOW_MS)),
        ));
      return { verified: false, limited: Number(ipAttempts?.total ?? 0) >= OTP_IP_MAX_EVENTS || failedAttempts >= OTP_MAX_ATTEMPTS };
    }

    await tx.update(signupEmailOtpChallenges).set({
      verifiedAt: now,
      expiresAt: new Date(now.getTime() + REGISTRATION_HANDOFF_MS),
      cooldownUntil: null,
    }).where(eq(signupEmailOtpChallenges.id, challenge.id));
    return { verified: true, limited: false };
  });

  if (result.limited) {
    res.status(429).json({
      error: { code: "EMAIL_VERIFICATION_RATE_LIMITED", message: "Try again in 15 minutes.", requestId: String(req.id) },
    });
    return;
  }
  if (!result.verified) {
    res.status(400).json({
      error: { code: "INVALID_EMAIL_CODE", message: "The verification code is invalid or expired.", requestId: String(req.id) },
    });
    return;
  }
  res.json(VerifySignupEmailOtpResponse.parse({
    email: parsed.data.email.trim().toLowerCase(),
    verified: true,
  }));
});

export default router;
