import { communityActivities, communityActivityTypes, db } from "@workspace/db";

export const COMMUNITY_ACTIVITY_MAX_PER_MINUTE = 3;
export const DEFAULT_COMMUNITY_ACTIVITY_SETTINGS = {
  publicEnabled: true,
  notificationsPerMinute: 1,
  enabledEventTypes: communityActivityTypes,
  minimumIntervalSeconds: 1,
  popupDurationSeconds: 5,
  maxSimultaneousPopups: 1,
} as const;

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
const countryCodesByName = new Map<string, string>();
for (let first = 65; first <= 90; first += 1) {
  for (let second = 65; second <= 90; second += 1) {
    const code = String.fromCharCode(first, second);
    const name = regionNames.of(code);
    if (name && name.toUpperCase() !== code && !/^unknown\b/i.test(name)) {
      countryCodesByName.set(normalizeCountryName(name), code);
    }
  }
}

function normalizeCountryName(value: string): string {
  return value.normalize("NFKC").trim().toLocaleLowerCase("en");
}

export function normalizeCountryCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return null;
  const name = regionNames.of(code);
  return name && name.toUpperCase() !== code && !/^unknown\b/i.test(name) ? code : null;
}

export function countryNameFromCode(value: unknown): string | null {
  const code = normalizeCountryCode(value);
  if (!code) return null;
  const name = regionNames.of(code);
  if (!name || name === code || /^unknown\b/i.test(name)) return null;
  return name;
}

export function countryCodeFromName(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  return countryCodesByName.get(normalizeCountryName(value)) ?? null;
}

export function formatCommunityActivity(activity: {
  eventType: string;
  countryName: string | null;
  campaignName: string | null;
  tokenSymbol: string | null;
  amount: string | null;
}): string {
  const participant = activity.countryName ? `A participant from ${activity.countryName}` : "A participant";
  const campaign = activity.campaignName ? ` in ${activity.campaignName}` : "";
  const amount = activity.amount && activity.tokenSymbol
    ? `${activity.amount} ${activity.tokenSymbol}`
    : activity.tokenSymbol ?? "";
  switch (activity.eventType) {
    case "user_joined":
      return activity.countryName ? `${participant} joined Airdrop Launchpad.` : "A new participant joined Airdrop Launchpad.";
    case "task_completed":
      return `${participant} completed a campaign task${campaign}.`;
    case "project_viewed":
      return activity.countryName ? `${participant} visited a project page.` : "A project page was visited.";
    case "blog_viewed":
      return activity.countryName ? `${participant} visited a blog page.` : "A blog page was visited.";
    case "referral_reward_accrued":
      return `Referral rewards were recorded${campaign}.`;
    case "claim_verified":
      return amount ? `${participant} claimed ${amount}${campaign}.` : `${participant} completed a verified claim${campaign}.`;
    case "deposit_verified":
      return amount ? `A verified deposit of ${amount} was recorded${campaign}.` : `Campaign funding was verified${campaign}.`;
    case "withdrawal_verified":
      return amount ? `A verified withdrawal of ${amount} was recorded${campaign}.` : "A verified withdrawal was completed.";
    default:
      return "A verified community activity was recorded.";
  }
}

export function planPopupBatch(input: {
  pendingCount: number;
  publishedInLastMinute: number;
  notificationsPerMinute: number;
  pendingEventTypes?: string[];
  enabledEventTypes?: readonly string[];
  lastPublishedAt?: Date | null;
  now?: Date;
  minimumIntervalSeconds?: number;
  activePopupCount?: number;
  maxSimultaneousPopups?: number;
}): { publishCount: number; skipCount: number; waitCount: number; disabledCount: number } {
  const perMinute = Math.max(1, Math.min(COMMUNITY_ACTIVITY_MAX_PER_MINUTE, Math.floor(input.notificationsPerMinute)));
  const pendingCount = Math.max(0, input.pendingCount);
  if (!pendingCount) return { publishCount: 0, skipCount: 0, waitCount: 0, disabledCount: 0 };

  const enabled = new Set(input.enabledEventTypes ?? communityActivityTypes);
  const eventTypes = input.pendingEventTypes ?? Array.from({ length: pendingCount }, () => "");
  const disabledCount = eventTypes.filter((type) => type && !enabled.has(type)).length;
  const eligibleCount = pendingCount - disabledCount;
  const remainingSlots = Math.max(0, perMinute - Math.max(0, input.publishedInLastMinute));
  if (!remainingSlots) {
    return { publishCount: 0, skipCount: disabledCount + eligibleCount, waitCount: 0, disabledCount };
  }

  const now = input.now ?? new Date();
  const minimumIntervalMs = Math.max(1, input.minimumIntervalSeconds ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.minimumIntervalSeconds) * 1_000;
  const intervalOpen = !input.lastPublishedAt || now.getTime() - input.lastPublishedAt.getTime() >= minimumIntervalMs;
  const activeSlots = Math.max(0, (input.maxSimultaneousPopups ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.maxSimultaneousPopups) - (input.activePopupCount ?? 0));
  if (!intervalOpen || !activeSlots) {
    const waitCount = Math.min(eligibleCount, remainingSlots);
    return { publishCount: 0, skipCount: disabledCount + eligibleCount - waitCount, waitCount, disabledCount };
  }

  const publishCount = Math.min(eligibleCount, remainingSlots, activeSlots, 1);
  const waitCount = Math.min(eligibleCount - publishCount, remainingSlots - publishCount);
  const skipCount = disabledCount + eligibleCount - publishCount - waitCount;
  return { publishCount, skipCount, waitCount, disabledCount };
}

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function recordCommunityActivity(
  tx: DbTransaction,
  input: Omit<typeof communityActivities.$inferInsert, "id" | "createdAt" | "popupStatus" | "popupPublishedAt">,
): Promise<void> {
  const countryCode = normalizeCountryCode(input.countryCode) ?? countryCodeFromName(input.countryName);
  await tx.insert(communityActivities).values({
    ...input,
    countryCode,
    popupStatus: "pending",
  });
}
