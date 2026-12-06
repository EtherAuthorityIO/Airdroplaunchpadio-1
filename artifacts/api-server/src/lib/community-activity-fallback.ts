import type { ListCommunityActivitiesResponse } from "@workspace/api-zod";
import type { z } from "zod/v4";
type ActivityList = z.infer<typeof ListCommunityActivitiesResponse>;
type CommunityActivityFallback = Omit<ActivityList["fallbackEvents"][number], "occurredAt"> & { occurredAt: string | null };
type CommunityActivityItem = Omit<ActivityList["items"][number], "createdAt"> & { createdAt: string };

export const LIVE_ACTIVITY_WINDOW_MS = 60_000;

// These are display copy, NOT people, events, analytics, or database seeds.
// No invented countries, timestamps, payments, rewards, or verified claims.
const EXAMPLES: CommunityActivityFallback[] = [
  { id: "00000000-0000-4000-8000-000000000001", eventType: "user_joined", message: "Example: A new participant joined Airdrop Launchpad.", countryName: null, countryCode: null, occurredAt: null, source: "demo" },
  { id: "00000000-0000-4000-8000-000000000002", eventType: "project_viewed", message: "Example: Someone visited a project page.", countryName: null, countryCode: null, occurredAt: null, source: "demo" },
  { id: "00000000-0000-4000-8000-000000000003", eventType: "blog_viewed", message: "Example: Someone visited a blog page.", countryName: null, countryCode: null, occurredAt: null, source: "demo" },
  { id: "00000000-0000-4000-8000-000000000004", eventType: "task_completed", message: "Example: A participant completed a campaign task.", countryName: null, countryCode: null, occurredAt: null, source: "demo" },
];

export function selectCommunityFallback(
  items: CommunityActivityItem[],
  enabledEventTypes: readonly string[],
): CommunityActivityFallback[] {
  const enabled = new Set(enabledEventTypes);
  const messages = new Set<string>();
  const history: CommunityActivityFallback[] = [];
  for (const item of items) {
    if (!enabled.has(item.eventType) || messages.has(item.message)) continue;
    messages.add(item.message);
    history.push({
      id: item.id, eventType: item.eventType, message: item.message,
      countryName: item.countryName, countryCode: item.countryCode,
      occurredAt: item.createdAt, source: "historical",
    });
  }
  return history.length >= 3 ? history : [
    ...history, ...EXAMPLES.filter((item) => enabled.has(item.eventType)),
  ];
}
