import { clerkClient } from "@clerk/express";
import { and, desc, eq, gt, isNotNull, isNull } from "drizzle-orm";
import {
  appUsers,
  db,
  signupEmailOtpChallenges,
  telegramOnboardingSettings,
  userTelegramOnboarding,
  type AppUser,
} from "@workspace/db";
import { HttpError } from "../middlewares/errors";
import { normalizeEmailAddress } from "./email-address";
import { isConfiguredSuperAdminEmail } from "./super-admin-bootstrap";
import { attachReferralAttribution, ensureReferralLink } from "./referral-profile";
import { countryCodeFromName, countryNameFromCode, normalizeCountryCode, recordCommunityActivity } from "./community-activity";
import { evaluateOnboardingGate } from "./telegram-onboarding";

export interface VerifiedPrimaryEmail {
  email: string;
  normalizedEmail: string;
  verifiedAt: Date;
}

export async function getVerifiedPrimaryEmail(userId: string): Promise<VerifiedPrimaryEmail> {
  const [localUser] = await db.select({
    email: appUsers.email,
    normalizedEmail: appUsers.normalizedEmail,
    emailVerifiedAt: appUsers.emailVerifiedAt,
  }).from(appUsers)
    .where(eq(appUsers.clerkUserId, userId))
    .limit(1);

  if (localUser?.email && localUser.normalizedEmail && localUser.emailVerifiedAt) {
    return {
      email: localUser.email,
      normalizedEmail: localUser.normalizedEmail,
      verifiedAt: localUser.emailVerifiedAt,
    };
  }

  const clerkUser = await clerkClient.users.getUser(userId);
  const primary = clerkUser.emailAddresses.find(
    (email) => email.id === clerkUser.primaryEmailAddressId,
  );
  if (!primary || primary.verification?.status !== "verified") {
    throw new HttpError(403, "EMAIL_NOT_VERIFIED", "Verify your email address before opening Airdrop Launchpad.");
  }
  const email = primary.emailAddress.trim().toLowerCase();
  return {
    email,
    normalizedEmail: normalizeEmailAddress(email),
    verifiedAt: new Date(),
  };
}

export async function syncRegisteredAccount(
  userId: string,
  referralCode?: string,
  countryCode?: string,
  referralSource?: "referral_link" | "user_edited",
): Promise<{ account: AppUser; referralAttribution: "none" | "attached" | "not_applied" }> {
  const verified = await getVerifiedPrimaryEmail(userId);
  const normalizedCountryCode = countryCode === undefined ? null : normalizeCountryCode(countryCode);
  const countryName = countryCode === undefined ? null : countryNameFromCode(normalizedCountryCode);
  if (countryCode !== undefined && !countryName) {
    throw new HttpError(400, "INVALID_COUNTRY", "Choose a valid country.");
  }
  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(appUsers)
        .where(eq(appUsers.clerkUserId, userId))
        .for("update")
        .limit(1);

      if (existing) {
        const isBootstrapAccount = isConfiguredSuperAdminEmail(verified.normalizedEmail);
        const [updated] = await tx.update(appUsers)
          .set({
            email: verified.email,
            normalizedEmail: verified.normalizedEmail,
            emailVerifiedAt: existing.emailVerifiedAt ?? verified.verifiedAt,
            ...(existing.countryName === null && countryName ? { countryName } : {}),
            ...(existing.countryCode === null && (countryCodeFromName(existing.countryName) ?? normalizedCountryCode)
              ? { countryCode: countryCodeFromName(existing.countryName) ?? normalizedCountryCode }
              : {}),
            ...(isBootstrapAccount ? { role: "super_admin" as const } : {}),
          })
          .where(eq(appUsers.clerkUserId, userId))
          .returning();
        if (!updated) throw new HttpError(500, "ACCOUNT_UNAVAILABLE", "Your account could not be opened.");
        const [onboardingSettings] = await tx.select().from(telegramOnboardingSettings)
          .where(eq(telegramOnboardingSettings.id, "primary"))
          .limit(1);
        const [onboardingState] = await tx.select().from(userTelegramOnboarding)
          .where(eq(userTelegramOnboarding.clerkUserId, userId))
          .limit(1);
        if (evaluateOnboardingGate(updated, onboardingSettings ?? null, onboardingState ?? null) !== "required") {
          await ensureReferralLink(tx, userId);
        }
        return {
          account: updated,
          referralAttribution: referralCode ? "not_applied" : "none",
        };
      }

      const [challenge] = await tx.select().from(signupEmailOtpChallenges)
        .where(and(
          eq(signupEmailOtpChallenges.normalizedEmail, verified.normalizedEmail),
          isNotNull(signupEmailOtpChallenges.verifiedAt),
          isNull(signupEmailOtpChallenges.consumedAt),
          gt(signupEmailOtpChallenges.expiresAt, new Date()),
        ))
        .orderBy(desc(signupEmailOtpChallenges.createdAt))
        .for("update")
        .limit(1);

      if (!challenge) {
        throw new HttpError(403, "SIGNUP_EMAIL_OTP_REQUIRED", "Complete email verification before creating your account.");
      }
      if (!countryName) {
        throw new HttpError(400, "COUNTRY_REQUIRED", "Select your country to finish creating your account.");
      }

      const [registered] = await tx.insert(appUsers).values({
        clerkUserId: userId,
        email: verified.email,
        normalizedEmail: verified.normalizedEmail,
        emailVerifiedAt: verified.verifiedAt,
        countryName,
        countryCode: normalizedCountryCode,
        role: isConfiguredSuperAdminEmail(verified.normalizedEmail) ? "super_admin" : "user",
      }).onConflictDoNothing().returning();
      if (!registered) {
        throw new HttpError(409, "EMAIL_ALREADY_REGISTERED", "A verified account already exists for this email.");
      }

      await recordCommunityActivity(tx, {
        actorUserId: userId,
        countryName,
        countryCode: normalizedCountryCode,
        eventType: "user_joined",
        campaignId: null,
        campaignName: null,
        tokenSymbol: null,
        amount: null,
      });
      const referralAttribution = await attachReferralAttribution(tx, userId, referralCode, referralSource);
      await tx.update(signupEmailOtpChallenges)
        .set({ consumedAt: new Date() })
        .where(eq(signupEmailOtpChallenges.id, challenge.id));
      return { account: registered, referralAttribution };
    });
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (isNormalizedEmailConflict(error)) {
      throw new HttpError(409, "EMAIL_ALREADY_REGISTERED", "A verified account already exists for this email.");
    }
    throw error;
  }
}

function isNormalizedEmailConflict(error: unknown): boolean {
  return typeof error === "object"
    && error !== null
    && "constraint" in error
    && error.constraint === "app_users_normalized_email_unique";
}
