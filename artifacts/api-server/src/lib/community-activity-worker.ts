import { and, asc, count, eq, gt, gte, inArray, lt, sql } from "drizzle-orm";
import { communityActivities, communityActivitySettings, db } from "@workspace/db";
import {
  DEFAULT_COMMUNITY_ACTIVITY_SETTINGS,
  planPopupBatch,
} from "./community-activity";
import { logger } from "./logger";
import { LIVE_ACTIVITY_WINDOW_MS } from "./community-activity-fallback";

const DISPATCH_INTERVAL_MS = 1_000;
const WINDOW_MS = 60_000;
const MAX_PENDING_PER_TICK = 100;

export async function dispatchCommunityActivityPopups(now = new Date(), database: typeof db = db): Promise<void> {
  await database.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('community-activity-popup-dispatch'))`);
    const [settings] = await tx.select().from(communityActivitySettings)
      .where(eq(communityActivitySettings.id, "primary"))
      .limit(1);
    const liveSince = new Date(now.getTime() - LIVE_ACTIVITY_WINDOW_MS);
    const expired = await tx.select({ id: communityActivities.id }).from(communityActivities).where(and(
      eq(communityActivities.popupStatus, "pending"), lt(communityActivities.createdAt, liveSince),
    )).limit(MAX_PENDING_PER_TICK).for("update");
    if (expired.length) await tx.update(communityActivities).set({ popupStatus: "skipped" })
      .where(inArray(communityActivities.id, expired.map((event) => event.id)));
    const pending = await tx.select({
      id: communityActivities.id,
      eventType: communityActivities.eventType,
      createdAt: communityActivities.createdAt,
    })
      .from(communityActivities)
      .where(and(eq(communityActivities.popupStatus, "pending"), gte(communityActivities.createdAt, liveSince)))
      .orderBy(asc(communityActivities.createdAt))
      .limit(MAX_PENDING_PER_TICK)
      .for("update");
    if (!pending.length) return;

    if (!(settings?.publicEnabled ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.publicEnabled)) {
      await tx.update(communityActivities)
        .set({ popupStatus: "skipped" })
        .where(inArray(communityActivities.id, pending.map((event) => event.id)));
      return;
    }

    const [publishedCount] = await tx.select({ total: count() })
      .from(communityActivities)
      .where(and(
        eq(communityActivities.popupStatus, "published"),
        gte(communityActivities.popupPublishedAt, new Date(now.getTime() - WINDOW_MS)),
      ));
    const [latestPublished] = await tx.select({ publishedAt: communityActivities.popupPublishedAt })
      .from(communityActivities)
      .where(and(
        eq(communityActivities.popupStatus, "published"),
        gte(communityActivities.popupPublishedAt, new Date(now.getTime() - WINDOW_MS)),
      ))
      .orderBy(sql`${communityActivities.popupPublishedAt} DESC`)
      .limit(1);
    const activeSince = new Date(now.getTime() - (settings?.popupDurationSeconds ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.popupDurationSeconds) * 1_000);
    const [activeCount] = await tx.select({ total: count() })
      .from(communityActivities)
      .where(and(
        eq(communityActivities.popupStatus, "published"),
        gt(communityActivities.popupPublishedAt, activeSince),
      ));
    const { publishCount, skipCount } = planPopupBatch({
      pendingCount: pending.length,
      publishedInLastMinute: Number(publishedCount?.total ?? 0),
      notificationsPerMinute: settings?.notificationsPerMinute ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.notificationsPerMinute,
      pendingEventTypes: pending.map((event) => event.eventType),
      enabledEventTypes: settings?.enabledEventTypes ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.enabledEventTypes,
      lastPublishedAt: latestPublished?.publishedAt,
      now,
      minimumIntervalSeconds: settings?.minimumIntervalSeconds ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.minimumIntervalSeconds,
      activePopupCount: Number(activeCount?.total ?? 0),
      maxSimultaneousPopups: settings?.maxSimultaneousPopups ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.maxSimultaneousPopups,
    });
    const enabledTypes = new Set(settings?.enabledEventTypes ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.enabledEventTypes);
    const eligiblePending = pending.filter((event) => enabledTypes.has(event.eventType as (typeof DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.enabledEventTypes)[number]));
    const publishIds = eligiblePending.slice(0, publishCount).map((event) => event.id);
    const skipIds = pending
      .filter((event) => !enabledTypes.has(event.eventType as (typeof DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.enabledEventTypes)[number]))
      .map((event) => event.id);
    if (skipCount > 0) {
      const additionalSkipIds = eligiblePending.slice(publishCount, publishCount + skipCount - skipIds.length).map((event) => event.id);
      skipIds.push(...additionalSkipIds);
    }
    if (publishIds.length) {
      await tx.update(communityActivities)
        .set({ popupStatus: "published", popupPublishedAt: now })
        .where(inArray(communityActivities.id, publishIds));
    }
    if (skipIds.length) {
      await tx.update(communityActivities)
        .set({ popupStatus: "skipped" })
        .where(inArray(communityActivities.id, skipIds));
    }
  });
}

export function startCommunityActivityDispatcher(): () => void {
  let isRunning = false;
  const tick = async () => {
    if (isRunning) return;
    isRunning = true;
    try {
      await dispatchCommunityActivityPopups();
    } catch (error) {
      logger.error({ err: error }, "Community activity popup dispatch failed");
    } finally {
      isRunning = false;
    }
  };
  void tick();
  const interval = setInterval(() => { void tick(); }, DISPATCH_INTERVAL_MS);
  interval.unref();
  return () => clearInterval(interval);
}
