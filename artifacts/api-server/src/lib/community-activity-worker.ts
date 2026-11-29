import { and, asc, count, eq, gte, inArray, sql } from "drizzle-orm";
import { communityActivities, communityActivitySettings, db } from "@workspace/db";
import {
  DEFAULT_COMMUNITY_ACTIVITY_SETTINGS,
  planPopupBatch,
} from "./community-activity";
import { logger } from "./logger";

const DISPATCH_INTERVAL_MS = 5_000;
const WINDOW_MS = 60_000;
const MAX_PENDING_PER_TICK = 100;

export async function dispatchCommunityActivityPopups(now = new Date()): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('community-activity-popup-dispatch'))`);
    const [settings] = await tx.select().from(communityActivitySettings)
      .where(eq(communityActivitySettings.id, "primary"))
      .limit(1);
    const pending = await tx.select({ id: communityActivities.id })
      .from(communityActivities)
      .where(eq(communityActivities.popupStatus, "pending"))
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
    const { publishCount, skipCount } = planPopupBatch({
      pendingCount: pending.length,
      publishedInLastMinute: Number(publishedCount?.total ?? 0),
      notificationsPerMinute: settings?.notificationsPerMinute ?? DEFAULT_COMMUNITY_ACTIVITY_SETTINGS.notificationsPerMinute,
    });
    const publishIds = pending.slice(0, publishCount).map((event) => event.id);
    const skipIds = pending.slice(publishCount, publishCount + skipCount).map((event) => event.id);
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
