import { clerkClient } from "@clerk/express";
import { and, desc, eq, gt, isNotNull, isNull } from "drizzle-orm";
import {
  appAuthIdentities,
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
  readVerifiedEmail: (id: string) => Promise<VerifiedPrimaryEmail> = getVerifiedPrimaryEmail,
): Promise<{ account: AppUser; referralAttribution: "none" | "attached" | "not_applied" }> {
  const verified = await readVerifiedEmail(userId);
  const normalizedCountryCode = countryCode === undefined ? null : normalizeCountryCode(countryCode);
  const countryName = countryCode === undefined ? null : countryNameFromCode(normalizedCountryCode);
  if (countryCode !== undefined && !countryName) {
    throw new HttpError(400, "INVALID_COUNTRY", "Choose a valid country.");
  }
  try {
    return await db.transaction(async (tx) => {
      const [identityLink] = await tx.select().from(appAuthIdentities)
        .where(eq(appAuthIdentities.clerkUserId, userId))
        .for("update")
        .limit(1);
      const canonicalUserId = identityLink?.appUserId ?? userId;
      let [existing] = await tx.select().from(appUsers)
        .where(eq(appUsers.clerkUserId, canonicalUserId))
        .for("update")
        .limit(1);

      if (!existing && !identityLink) {
        const [emailMatch] = await tx.select().from(appUsers)
          .where(eq(appUsers.normalizedEmail, verified.normalizedEmail))
          .for("update")
          .limit(1);
        if (emailMatch) {
          if (!emailMatch.emailVerifiedAt) {
            throw new HttpError(409, "EMAIL_ALREADY_REGISTERED", "An account already exists for this email. Sign in using its original method.");
          }

          if (emailMatch.clerkUserId !== userId) {
            const [createdLink] = await tx.insert(appAuthIdentities).values({
              clerkUserId: userId,
              appUserId: emailMatch.clerkUserId,
            }).onConflictDoNothing().returning({ appUserId: appAuthIdentities.appUserId });
            const [storedLink] = createdLink
              ? [createdLink]
              : await tx.select({ appUserId: appAuthIdentities.appUserId })
                .from(appAuthIdentities)
                .where(eq(appAuthIdentities.clerkUserId, userId))
                .limit(1);
            if (!storedLink || storedLink.appUserId !== emailMatch.clerkUserId) {
              throw new HttpError(409, "IDENTITY_ALREADY_LINKED", "This sign-in identity is already connected to another account.");
            }
          }
          existing = emailMatch;
        }
      }

      if (existing) {
        const isCanonicalIdentity = existing.clerkUserId === userId;
        const isBootstrapAccount = isCanonicalIdentity && isConfiguredSuperAdminEmail(verified.normalizedEmail);
        const accountUpdates = {
          ...(isCanonicalIdentity ? {
            email: verified.email,
            normalizedEmail: verified.normalizedEmail,
            emailVerifiedAt: existing.emailVerifiedAt ?? verified.verifiedAt,
          } : {}),
          ...(existing.countryName === null && countryName ? { countryName } : {}),
          ...(existing.countryCode === null && (countryCodeFromName(existing.countryName) ?? normalizedCountryCode)
            ? { countryCode: countryCodeFromName(existing.countryName) ?? normalizedCountryCode }
            : {}),
          ...(isBootstrapAccount ? { role: "super_admin" as const } : {}),
        };
        const [updated] = Object.keys(accountUpdates).length
          ? await tx.update(appUsers)
            .set(accountUpdates)
            .where(eq(appUsers.clerkUserId, existing.clerkUserId))
            .returning()
          : [existing];
        if (!updated) throw new HttpError(500, "ACCOUNT_UNAVAILABLE", "Your account could not be opened.");
        const [onboardingSettings] = await tx.select().from(telegramOnboardingSettings)
          .where(eq(telegramOnboardingSettings.id, "primary"))
          .limit(1);
        const [onboardingState] = await tx.select().from(userTelegramOnboarding)
          .where(eq(userTelegramOnboarding.clerkUserId, updated.clerkUserId))
          .limit(1);
        if (evaluateOnboardingGate(updated, onboardingSettings ?? null, onboardingState ?? null) !== "required") {
          await ensureReferralLink(tx, updated.clerkUserId);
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
