import { randomBytes } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import {
  appUsers,
  db,
  referralLinks,
  referralRelationships,
  referralSponsorAuditLogs,
  telegramOnboardingSettings,
  userTelegramHandleHistory,
  userTelegramOnboarding,
} from "@workspace/db";

type DbClient = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];
type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export function normalizeTelegramHandle(raw: string | null | undefined): string {
  if (!raw) return "";
  const cleaned = raw.trim().replace(/^@+/, "");
  if (!/^[A-Za-z0-9_]{3,64}$/.test(cleaned)) return "";
  return cleaned;
}

export function normalizedTelegramHandleKey(raw: string | null | undefined): string | null {
  const cleaned = normalizeTelegramHandle(raw);
  return cleaned ? cleaned.toLowerCase() : null;
}

export function formatReferralId(telegramUsername: string | null | undefined, referralCode: string): string {
  const handle = normalizeTelegramHandle(telegramUsername);
  return handle ? `@${handle}` : referralCode;
}

export async function recordTelegramHandleChange(
  tx: DbTransaction,
  input: {
    clerkUserId: string;
    telegramUserId: string | null;
    newUsername: string | null | undefined;
    changeSource: "telegram_verification" | "user_profile_update" | "admin_correction";
    changedByUserId?: string | null;
    reason?: string | null;
    now?: Date;
  },
): Promise<{ changed: boolean; previousUsername: string | null; currentUsername: string | null }> {
  const now = input.now ?? new Date();
  const cleanNew = normalizeTelegramHandle(input.newUsername);
  const normNew = cleanNew ? cleanNew.toLowerCase() : null;

  const openRows = await tx.select().from(userTelegramHandleHistory)
    .where(and(
      eq(userTelegramHandleHistory.clerkUserId, input.clerkUserId),
      isNull(userTelegramHandleHistory.activeUntil),
    ))
    .orderBy(desc(userTelegramHandleHistory.activeFrom));

  const currentOpen = openRows[0] ?? null;
  if (!cleanNew || !normNew) {
    return {
      changed: false,
      previousUsername: currentOpen?.telegramUsername ?? null,
      currentUsername: currentOpen?.telegramUsername ?? null,
    };
  }

  if (currentOpen && currentOpen.normalizedUsername === normNew && currentOpen.telegramUsername === cleanNew) {
    return {
      changed: false,
      previousUsername: currentOpen.telegramUsername,
      currentUsername: cleanNew,
    };
  }

  if (openRows.length > 0) {
    await tx.update(userTelegramHandleHistory)
      .set({ activeUntil: now })
      .where(and(
        eq(userTelegramHandleHistory.clerkUserId, input.clerkUserId),
        isNull(userTelegramHandleHistory.activeUntil),
      ));
  }

  await tx.insert(userTelegramHandleHistory).values({
    clerkUserId: input.clerkUserId,
    telegramUserId: input.telegramUserId,
    telegramUsername: cleanNew,
    normalizedUsername: normNew,
    changeSource: input.changeSource,
    changedByUserId: input.changedByUserId ?? null,
    reason: input.reason ?? null,
    activeFrom: now,
    activeUntil: null,
  });

  return {
    changed: true,
    previousUsername: currentOpen?.telegramUsername ?? null,
    currentUsername: cleanNew,
  };
}

export async function ensureReferralLink(
  tx: DbTransaction,
  ownerUserId: string,
) {
  const [existing] = await tx.select().from(referralLinks)
    .where(eq(referralLinks.ownerUserId, ownerUserId))
    .limit(1);
  if (existing) return existing;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = randomBytes(12).toString("base64url");
    const [created] = await tx.insert(referralLinks).values({ ownerUserId, code })
      .onConflictDoNothing()
      .returning();
    if (created) return created;
    const [concurrent] = await tx.select().from(referralLinks)
      .where(eq(referralLinks.ownerUserId, ownerUserId))
      .limit(1);
    if (concurrent) return concurrent;
  }

  throw new Error("A unique referral link could not be created.");
}

export interface ResolvedSponsorAccount {
  clerkUserId: string;
  internalUserId: string;
  referralCode: string;
  telegramUsername: string | null;
  referralId: string;
  isDefaultSponsor: boolean;
}

async function buildResolvedSponsor(
  database: DbClient,
  clerkUserId: string,
  isDefaultSponsor: boolean,
): Promise<ResolvedSponsorAccount | null> {
  const [user] = await database.select({
    clerkUserId: appUsers.clerkUserId,
    internalUserId: appUsers.internalUserId,
    status: appUsers.status,
  }).from(appUsers)
    .where(eq(appUsers.clerkUserId, clerkUserId))
    .limit(1);
  if (!user || user.status !== "active") return null;

  const [link] = await database.select({ code: referralLinks.code })
    .from(referralLinks)
    .where(eq(referralLinks.ownerUserId, clerkUserId))
    .limit(1);

  const [onboarding] = await database.select({
    telegramUsername: userTelegramOnboarding.telegramUsername,
  }).from(userTelegramOnboarding)
    .where(eq(userTelegramOnboarding.clerkUserId, clerkUserId))
    .limit(1);

  const telegramUsername = normalizeTelegramHandle(onboarding?.telegramUsername) || null;
  const code = link?.code ?? "";
  const referralId = telegramUsername ? `@${telegramUsername}` : (code || user.clerkUserId);

  return {
    clerkUserId: user.clerkUserId,
    internalUserId: user.internalUserId,
    referralCode: code,
    telegramUsername,
    referralId,
    isDefaultSponsor,
  };
}

export async function resolveDefaultSponsor(
  database: DbClient = db,
): Promise<ResolvedSponsorAccount | null> {
  const [settings] = await database.select({
    defaultSponsorUserId: telegramOnboardingSettings.defaultSponsorUserId,
    companyTelegramHandle: telegramOnboardingSettings.companyTelegramHandle,
  }).from(telegramOnboardingSettings)
    .where(eq(telegramOnboardingSettings.id, "primary"))
    .limit(1);

  if (!settings?.defaultSponsorUserId) return null;
  const resolved = await buildResolvedSponsor(database, settings.defaultSponsorUserId, true);
  if (!resolved) return null;

  const companyHandle = normalizeTelegramHandle(settings.companyTelegramHandle);
  if (!resolved.telegramUsername && companyHandle) {
    return {
      ...resolved,
      telegramUsername: companyHandle,
      referralId: `@${companyHandle}`,
    };
  }
  return resolved;
}

export async function resolveReferralSponsor(
  database: DbClient,
  rawInput: string | null | undefined,
): Promise<ResolvedSponsorAccount | null> {
  const trimmed = rawInput?.trim() ?? "";
  if (!trimmed) return null;

  // 1. Exact match on permanent / legacy referral link code
  if (/^[A-Za-z0-9_-]{12,32}$/.test(trimmed)) {
    const [link] = await database.select({ ownerUserId: referralLinks.ownerUserId })
      .from(referralLinks)
      .where(eq(referralLinks.code, trimmed))
      .limit(1);
    if (link) {
      return buildResolvedSponsor(database, link.ownerUserId, false);
    }
  }

  // 2. Match against current verified / active Telegram username
  const normHandle = normalizedTelegramHandleKey(trimmed);
  if (normHandle) {
    const [activeTg] = await database.select({
      clerkUserId: userTelegramOnboarding.clerkUserId,
    }).from(userTelegramOnboarding)
      .where(eq(userTelegramOnboarding.normalizedTelegramUsername, normHandle))
      .limit(1);
    if (activeTg) {
      return buildResolvedSponsor(database, activeTg.clerkUserId, false);
    }

    // 3. Fallback to historical Telegram handle so old referral links keep working after handle updates
    const [historicalTg] = await database.select({
      clerkUserId: userTelegramHandleHistory.clerkUserId,
    }).from(userTelegramHandleHistory)
      .where(eq(userTelegramHandleHistory.normalizedUsername, normHandle))
      .orderBy(desc(userTelegramHandleHistory.activeFrom))
      .limit(1);
    if (historicalTg) {
      return buildResolvedSponsor(database, historicalTg.clerkUserId, false);
    }

    // 4. Match company main Telegram handle if configured with a default sponsor
    const [settings] = await database.select({
      companyTelegramHandle: telegramOnboardingSettings.companyTelegramHandle,
      defaultSponsorUserId: telegramOnboardingSettings.defaultSponsorUserId,
    }).from(telegramOnboardingSettings)
      .where(eq(telegramOnboardingSettings.id, "primary"))
      .limit(1);
    if (
      settings?.defaultSponsorUserId
      && normalizedTelegramHandleKey(settings.companyTelegramHandle) === normHandle
    ) {
      return resolveDefaultSponsor(database);
    }
  }

  return null;
}

export async function wouldCreateReferralCycle(
  tx: DbClient,
  referredUserId: string,
  candidateReferrerUserId: string,
): Promise<boolean> {
  if (referredUserId === candidateReferrerUserId) return true;
  const visited = new Set([referredUserId]);
  let ancestorId: string | null = candidateReferrerUserId;
  while (ancestorId) {
    if (visited.has(ancestorId)) return true;
    visited.add(ancestorId);
    const [parent] = await tx.select({
      referrerUserId: referralRelationships.referrerUserId,
    }).from(referralRelationships)
      .where(eq(referralRelationships.referredUserId, ancestorId))
      .limit(1);
    ancestorId = parent?.referrerUserId ?? null;
  }
  return false;
}

export async function attachReferralAttribution(
  tx: DbTransaction,
  referredUserId: string,
  rawReferralCode: string | undefined,
  referralSource?: "referral_link" | "user_edited",
): Promise<"none" | "attached" | "not_applied"> {
  const trimmed = rawReferralCode?.trim() ?? "";

  let sponsor: ResolvedSponsorAccount | null = null;
  let assignmentSource: "referral_link" | "user_edited" | "default_sponsor" = referralSource ?? "referral_link";
  let codeUsed = trimmed;

  if (trimmed) {
    sponsor = await resolveReferralSponsor(tx, trimmed);
    if (!sponsor) return "not_applied";
  } else {
    sponsor = await resolveDefaultSponsor(tx);
    if (!sponsor) return "none";
    assignmentSource = "default_sponsor";
    codeUsed = sponsor.referralId;
  }

  if (await wouldCreateReferralCycle(tx, referredUserId, sponsor.clerkUserId)) {
    return trimmed ? "not_applied" : "none";
  }

  const sponsorLink = sponsor.referralCode
    ? { code: sponsor.referralCode }
    : await ensureReferralLink(tx, sponsor.clerkUserId);

  const [created] = await tx.insert(referralRelationships).values({
    referredUserId,
    referrerUserId: sponsor.clerkUserId,
    referralCode: codeUsed || sponsorLink.code,
  }).onConflictDoNothing().returning();

  if (!created) return trimmed ? "not_applied" : "none";

  await tx.insert(referralSponsorAuditLogs).values({
    referredUserId,
    previousReferrerUserId: null,
    newReferrerUserId: sponsor.clerkUserId,
    referralCodeUsed: codeUsed || sponsorLink.code,
    assignmentSource,
    actorUserId: referredUserId,
    reason: assignmentSource === "default_sponsor"
      ? "Assigned configured company default sponsor during registration."
      : assignmentSource === "user_edited"
        ? "Confirmed user-edited Referral ID during registration."
        : "Attached sponsor from referral link during registration.",
  });

  return "attached";
}
