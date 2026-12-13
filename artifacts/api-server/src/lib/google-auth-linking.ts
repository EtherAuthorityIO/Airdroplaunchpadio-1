import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import {
  appAuthIdentities,
  appUsers,
  db,
  telegramOnboardingSettings,
  userTelegramOnboarding,
  type AppUser,
} from "@workspace/db";
import { HttpError } from "../middlewares/errors";
import { normalizeEmailAddress } from "./email-address";
import { isConfiguredSuperAdminEmail } from "./super-admin-bootstrap";
import {
  countryNameFromCode,
  normalizeCountryCode,
  recordCommunityActivity,
} from "./community-activity";
import { evaluateOnboardingGate } from "./telegram-onboarding";
import { attachReferralAttribution, ensureReferralLink } from "./referral-profile";

export type GoogleAccountMode = "signin" | "signup";

export interface GoogleAccountExchangeInput {
  clerkUserId: string;
  email: string;
  mode: GoogleAccountMode;
  countryCode?: string;
  referralCode?: string;
  referralSource?: "referral_link" | "user_edited";
  verifiedAt: Date;
}

export function hasVerifiedGoogleExternalAccount(
  externalAccounts: ReadonlyArray<{
    provider: string;
    emailAddress: string;
    verification?: { status?: string | null } | null;
  }>,
  normalizedEmail: string,
): boolean {
  return externalAccounts.some((account) => {
    const provider = account.provider.toLowerCase();
    if (provider !== "oauth_google" && provider !== "google") return false;
    if (account.verification?.status !== "verified") return false;
    try {
      return normalizeEmailAddress(account.emailAddress) === normalizedEmail;
    } catch {
      return false;
    }
  });
}

export interface GoogleAccountExchangeResult {
  user: AppUser;
  created: boolean;
  referralAttribution: "none" | "attached" | "not_applied";
}

async function linkIdentity(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  clerkUserId: string,
  appUserId: string,
): Promise<void> {
  if (clerkUserId === appUserId) return;

  await tx.insert(appAuthIdentities).values({ clerkUserId, appUserId }).onConflictDoNothing();
  const [savedIdentity] = await tx.select({ appUserId: appAuthIdentities.appUserId })
    .from(appAuthIdentities)
    .where(eq(appAuthIdentities.clerkUserId, clerkUserId))
    .limit(1);
  if (savedIdentity?.appUserId !== appUserId) {
    throw new HttpError(409, "GOOGLE_IDENTITY_CONFLICT", "This Google identity is already linked to a different account.");
  }
}

async function updateVerifiedEmail(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  existing: AppUser,
  input: GoogleAccountExchangeInput,
  normalizedEmail: string,
): Promise<AppUser> {
  if (existing.normalizedEmail && existing.normalizedEmail !== normalizedEmail) {
    throw new HttpError(409, "GOOGLE_EMAIL_CONFLICT", "This Google email does not match the existing account.");
  }

  const needsUpdate = !existing.email || !existing.normalizedEmail || !existing.emailVerifiedAt;
  if (!needsUpdate) return existing;

  const [updated] = await tx.update(appUsers).set({
    email: existing.email ?? input.email.trim().toLowerCase(),
    normalizedEmail: existing.normalizedEmail ?? normalizedEmail,
    emailVerifiedAt: existing.emailVerifiedAt ?? input.verifiedAt,
  }).where(eq(appUsers.clerkUserId, existing.clerkUserId)).returning();
  return updated ?? existing;
}

/**
 * Exchange a verified Google identity for the app's own session account.
 * Existing app user IDs stay canonical; the Clerk identity is stored only as an alias.
 */
export async function resolveGoogleAppAccount(
  input: GoogleAccountExchangeInput,
  database: typeof db = db,
): Promise<GoogleAccountExchangeResult> {
  let normalizedEmail: string;
  try {
    normalizedEmail = normalizeEmailAddress(input.email);
  } catch {
    throw new HttpError(403, "GOOGLE_EMAIL_UNVERIFIED", "Google did not provide a valid verified email address.");
  }

  return database.transaction(async (tx) => {
    // Serialize attempts for one normalized email so concurrent OAuth returns cannot create duplicate app users.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${normalizedEmail}, 0))`);

    const [mappedIdentity] = await tx.select({ appUserId: appAuthIdentities.appUserId })
      .from(appAuthIdentities)
      .where(eq(appAuthIdentities.clerkUserId, input.clerkUserId))
      .limit(1);

    let mappedUser: AppUser | undefined;
    if (mappedIdentity) {
      [mappedUser] = await tx.select().from(appUsers)
        .where(eq(appUsers.clerkUserId, mappedIdentity.appUserId))
        .limit(1);
      if (!mappedUser) {
        throw new HttpError(409, "GOOGLE_IDENTITY_CONFLICT", "The linked Airdrop Launchpad account is unavailable.");
      }
    }

    const [sameClerkAccount] = await tx.select().from(appUsers)
      .where(eq(appUsers.clerkUserId, input.clerkUserId))
      .limit(1);
    const [sameEmailAccount] = await tx.select().from(appUsers)
      .where(eq(appUsers.normalizedEmail, normalizedEmail))
      .limit(1);

    if (mappedUser && sameClerkAccount && mappedUser.clerkUserId !== sameClerkAccount.clerkUserId) {
      throw new HttpError(409, "GOOGLE_IDENTITY_CONFLICT", "This Google identity is already assigned to a different account.");
    }
    if (sameClerkAccount && sameEmailAccount && sameClerkAccount.clerkUserId !== sameEmailAccount.clerkUserId) {
      throw new HttpError(409, "GOOGLE_IDENTITY_CONFLICT", "This Google identity cannot be safely matched to one account.");
    }

    let existing = mappedUser ?? sameClerkAccount ?? sameEmailAccount;
    if (mappedUser && sameEmailAccount && mappedUser.clerkUserId !== sameEmailAccount.clerkUserId) {
      throw new HttpError(409, "GOOGLE_IDENTITY_CONFLICT", "This Google identity is already linked to a different account.");
    }

    if (existing) {
      if (existing.status !== "active") {
        throw new HttpError(403, "ACCOUNT_UNAVAILABLE", "This account is currently suspended.");
      }
      existing = await updateVerifiedEmail(tx, existing, input, normalizedEmail);
      await linkIdentity(tx, input.clerkUserId, existing.clerkUserId);
      return { user: existing, created: false, referralAttribution: "none" };
    }

    if (input.mode === "signin") {
      throw new HttpError(404, "GOOGLE_ACCOUNT_NOT_REGISTERED", "No Airdrop Launchpad account matches this Google email. Create an account first.");
    }

    const countryCode = normalizeCountryCode(input.countryCode);
    const countryName = countryNameFromCode(countryCode);
    if (!countryCode || !countryName) {
      throw new HttpError(400, "INVALID_COUNTRY", "Choose a valid country before creating an account with Google.");
    }

    const newUserId = `local_${randomUUID()}`;
    const [createdUser] = await tx.insert(appUsers).values({
      clerkUserId: newUserId,
      email: input.email.trim().toLowerCase(),
      normalizedEmail,
      emailVerifiedAt: input.verifiedAt,
      countryName,
      countryCode,
      role: isConfiguredSuperAdminEmail(normalizedEmail) ? "super_admin" : "user",
    }).onConflictDoNothing().returning();

    if (!createdUser) {
      // A racing registration may have created this verified email. Link to it only if it is the sole match.
      const [racedUser] = await tx.select().from(appUsers)
        .where(eq(appUsers.normalizedEmail, normalizedEmail))
        .limit(1);
      if (!racedUser || racedUser.status !== "active") {
        throw new HttpError(409, "GOOGLE_IDENTITY_CONFLICT", "This Google email could not be linked safely.");
      }
      await linkIdentity(tx, input.clerkUserId, racedUser.clerkUserId);
      return { user: racedUser, created: false, referralAttribution: "none" };
    }

    await linkIdentity(tx, input.clerkUserId, createdUser.clerkUserId);
    await recordCommunityActivity(tx, {
      actorUserId: createdUser.clerkUserId,
      countryName,
      countryCode,
      eventType: "user_joined",
      campaignId: null,
      campaignName: null,
      tokenSymbol: null,
      amount: null,
    });

    const referralAttribution = await attachReferralAttribution(
      tx,
      createdUser.clerkUserId,
      input.referralCode,
      input.referralSource,
    );
    const [onboardingSettings] = await tx.select().from(telegramOnboardingSettings)
      .where(eq(telegramOnboardingSettings.id, "primary"))
      .limit(1);
    const [onboardingState] = await tx.select().from(userTelegramOnboarding)
      .where(eq(userTelegramOnboarding.clerkUserId, createdUser.clerkUserId))
      .limit(1);
    if (evaluateOnboardingGate(createdUser, onboardingSettings ?? null, onboardingState ?? null) !== "required") {
      await ensureReferralLink(tx, createdUser.clerkUserId);
    }

    return { user: createdUser, created: true, referralAttribution };
  });
}
