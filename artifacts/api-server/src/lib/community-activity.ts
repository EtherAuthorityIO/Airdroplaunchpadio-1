import { communityActivities, db } from "@workspace/db";

export const COMMUNITY_ACTIVITY_POPUP_SECONDS = 5;
export const COMMUNITY_ACTIVITY_MAX_PER_MINUTE = 3;
export const DEFAULT_COMMUNITY_ACTIVITY_SETTINGS = {
  publicEnabled: true,
  notificationsPerMinute: 1,
} as const;

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });

export function countryNameFromCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return null;
  const name = regionNames.of(code);
  if (!name || name === code || /^unknown\b/i.test(name)) return null;
  return name;
}

export function formatCommunityActivity(activity: {
  eventType: string;
  countryName: string | null;
  campaignName: string | null;
  tokenSymbol: string | null;
  amount: string | null;
}): string {
  const person = activity.countryName ? `Someone from ${activity.countryName}` : "Someone";
  const campaign = activity.campaignName ? ` in ${activity.campaignName}` : "";
  const amount = activity.amount && activity.tokenSymbol
    ? `${activity.amount} ${activity.tokenSymbol}`
    : activity.tokenSymbol ?? "";
  switch (activity.eventType) {
    case "user_joined":
      return activity.countryName ? `Someone joined from ${activity.countryName}.` : "Someone joined Airdrop Launchpad.";
    case "task_completed":
      return `${person} completed a campaign task${campaign}.`;
    case "referral_reward_accrued":
      return `Referral rewards were recorded${campaign}.`;
    case "claim_verified":
      return amount ? `${person} claimed ${amount}${campaign}.` : `${person} completed a verified claim${campaign}.`;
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
}): { publishCount: number; skipCount: number } {
  const perMinute = Math.max(1, Math.min(COMMUNITY_ACTIVITY_MAX_PER_MINUTE, Math.floor(input.notificationsPerMinute)));
  const remainingSlots = Math.max(0, perMinute - Math.max(0, input.publishedInLastMinute));
  const publishCount = Math.min(Math.max(0, input.pendingCount), remainingSlots);
  return { publishCount, skipCount: Math.max(0, input.pendingCount - publishCount) };
}

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function recordCommunityActivity(
  tx: DbTransaction,
  input: Omit<typeof communityActivities.$inferInsert, "id" | "createdAt" | "popupStatus" | "popupPublishedAt">,
): Promise<void> {
  await tx.insert(communityActivities).values({
    ...input,
    popupStatus: "pending",
  });
}
