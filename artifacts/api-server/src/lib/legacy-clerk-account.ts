import { clerkClient } from "@clerk/express";
import { eq } from "drizzle-orm";
import { appUsers, db, type AppUser } from "@workspace/db";
import { normalizeEmailAddress } from "./email-address";
import { isConfiguredSuperAdminEmail } from "./super-admin-bootstrap";

export interface LegacyClerkAccount {
  userId: string;
  email: string;
  verifiedAt: Date;
}

export interface LegacyClerkAccountRecord {
  id: string;
  primaryEmailAddressId: string | null;
  createdAt: number;
  emailAddresses: Array<{
    id: string;
    emailAddress: string;
    verification: { status: string; verifiedAt?: Date | null } | null;
  }>;
}

export async function ensureLegacyAppUserForPasswordReset(
  account: LegacyClerkAccount,
  normalizedEmail: string,
  database: typeof db = db,
): Promise<AppUser | null> {
  const [byId] = await database.select().from(appUsers)
    .where(eq(appUsers.clerkUserId, account.userId))
    .limit(1);
  if (byId) return byId.normalizedEmail === normalizedEmail ? byId : null;

  const [byEmail] = await database.select().from(appUsers)
    .where(eq(appUsers.normalizedEmail, normalizedEmail))
    .limit(1);
  if (byEmail) return null;

  const [created] = await database.insert(appUsers).values({
    clerkUserId: account.userId,
    email: account.email,
    normalizedEmail,
    emailVerifiedAt: account.verifiedAt,
    role: isConfiguredSuperAdminEmail(normalizedEmail) ? "super_admin" : "user",
  }).onConflictDoNothing().returning();
  if (created) return created;

  const [racedAccount] = await database.select().from(appUsers)
    .where(eq(appUsers.normalizedEmail, normalizedEmail))
    .limit(1);
  return racedAccount?.clerkUserId === account.userId ? racedAccount : null;
}

export function selectVerifiedLegacyClerkAccount(
  accounts: LegacyClerkAccountRecord[],
  normalizedEmail: string,
): LegacyClerkAccount | null {
  const candidates = new Map<string, LegacyClerkAccount>();
  for (const account of accounts) {
    const primary = account.emailAddresses.find((address) => address.id === account.primaryEmailAddressId);
    if (!primary || primary.verification?.status !== "verified") continue;
    let accountEmail: string;
    try {
      accountEmail = normalizeEmailAddress(primary.emailAddress);
    } catch {
      continue;
    }
    if (accountEmail !== normalizedEmail) continue;
    candidates.set(account.id, {
      userId: account.id,
      email: primary.emailAddress.trim().toLowerCase(),
      verifiedAt: primary.verification.verifiedAt ?? new Date(account.createdAt),
    });
  }
  return candidates.size === 1 ? [...candidates.values()][0] ?? null : null;
}

/**
 * Resolve a verified legacy account only for an OTP-based password recovery.
 * The returned Clerk ID remains the app's canonical account ID.
 */
export async function findVerifiedLegacyClerkAccount(
  email: string,
  normalizedEmail = normalizeEmailAddress(email),
): Promise<LegacyClerkAccount | null> {
  const accounts = new Map<string, LegacyClerkAccountRecord>();
  for (const queryEmail of new Set([email.trim().toLowerCase(), normalizedEmail])) {
    const page = await clerkClient.users.getUserList({ emailAddress: [queryEmail], limit: 20 });
    for (const account of page.data) accounts.set(account.id, account);
  }
  return selectVerifiedLegacyClerkAccount([...accounts.values()], normalizedEmail);
}
