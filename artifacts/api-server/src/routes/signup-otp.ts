import { Router, type IRouter } from "express";
import { and, count, eq, gt, isNull, sql } from "drizzle-orm";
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
import { developmentSignupOtpPreview, isDevelopmentSignupOtpLogEnabled } from "../lib/signup-otp-mode";
import { getResendStatus, sendSignupOtpEmail } from "../lib/resend";

const router: IRouter = Router();
const RATE_WINDOW_MS = 15 * 60 * 1000;
const OTP_LIFETIME_MS = 10 * 60 * 1000;
const REGISTRATION_HANDOFF_MS = 30 * 60 * 1000;
const OTP_COOLDOWN_MS = 15 * 60 * 1000;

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
  if (Number(result?.total ?? 0) >= 20) {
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
  const now = new Date();
  const keys = rateKeys(parsed.data.email, req.ip ?? "", secret);
  const developmentLogMode = isDevelopmentSignupOtpLogEnabled(process.env);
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
    if (Number(result?.total ?? 0) >= 3) {
      throw new HttpError(429, "EMAIL_VERIFICATION_RATE_LIMITED", "Try again in 15 minutes.");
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
    if (Number(failedResult?.total ?? 0) >= 5 || activeCooldown) {
      throw new HttpError(429, "EMAIL_VERIFICATION_RATE_LIMITED", "Try again in 15 minutes.");
    }
    await tx.insert(signupEmailOtpRateEvents).values({
      accountKeyHash: keys.accountKeyHash,
      ipHash: keys.ipHash,
      kind: "request",
    });
  });

  const genericResponseBody = RequestSignupEmailOtpResponse.parse({
    message: "If this address can be registered, a verification code will be sent.",
  });
  const [settings] = await db.select().from(emailSettings).limit(1);
  let senderVerified = false;
  if (settings?.senderEmail && settings.senderName) {
    const provider = await getResendStatus(settings);
    senderVerified = provider.senderVerified;
  }
  if (!senderVerified && !developmentLogMode) {
    throw new HttpError(503, "EMAIL_VERIFICATION_UNAVAILABLE", "Email verification is not configured.");
  }
  const [registered] = await db.select({ clerkUserId: appUsers.clerkUserId }).from(appUsers)
    .where(eq(appUsers.normalizedEmail, keys.normalizedEmail)).limit(1);
  if (registered) {
    res.status(202).json(genericResponseBody);
    return;
  }

  const code = generateEmailOtp();
  const expiresAt = new Date(now.getTime() + OTP_LIFETIME_MS);
  await db.insert(signupEmailOtpChallenges).values({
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
  });

  let usedDevelopmentLog = false;
  const logDevelopmentOtp = () => {
    usedDevelopmentLog = true;
    req.log.warn(
      { otpCode: code, expiresAt: expiresAt.toISOString() },
      "Temporary development signup OTP; available only in API Server logs",
    );
  };
  try {
    if (senderVerified && settings) {
      await sendSignupOtpEmail(settings, parsed.data.email.trim().toLowerCase(), code);
      if (developmentLogMode) logDevelopmentOtp();
    } else {
      logDevelopmentOtp();
    }
  } catch {
    if (developmentLogMode) {
      logDevelopmentOtp();
    } else {
      await db.delete(signupEmailOtpChallenges)
        .where(eq(signupEmailOtpChallenges.normalizedEmail, keys.normalizedEmail));
      throw new HttpError(503, "EMAIL_VERIFICATION_UNAVAILABLE", "Email verification could not be delivered.");
    }
  }

  const responseBody = RequestSignupEmailOtpResponse.parse({
    ...developmentSignupOtpPreview(process.env, code, expiresAt),
    message: usedDevelopmentLog
      ? "If this address can be registered, the temporary code will appear in the API Server development log."
      : genericResponseBody.message,
  });
  res.status(202).json(responseBody);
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
    const [challenge] = await tx.select().from(signupEmailOtpChallenges)
      .where(eq(signupEmailOtpChallenges.normalizedEmail, keys.normalizedEmail))
      .for("update")
      .limit(1);
    if (!challenge || challenge.expiresAt <= now || challenge.consumedAt) {
      return { verified: false, limited: false };
    }
    if (challenge.cooldownUntil && challenge.cooldownUntil > now) {
      return { verified: false, limited: true };
    }

    const suppliedHash = hashEmailOtp(secret, keys.normalizedEmail, parsed.data.code);
    if (!safeEqualHex(challenge.codeHash, suppliedHash)) {
      const failedAttempts = challenge.failedAttempts + 1;
      await tx.update(signupEmailOtpChallenges).set({
        failedAttempts,
        cooldownUntil: failedAttempts >= 5 ? new Date(now.getTime() + OTP_COOLDOWN_MS) : null,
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
      return { verified: false, limited: Number(ipAttempts?.total ?? 0) >= 20 || failedAttempts >= 5 };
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
