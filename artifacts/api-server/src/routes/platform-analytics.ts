import { Router, type IRouter } from "express";
import { getRequestAuth } from "../lib/session-auth";
import { createHash } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { analyticsSettings, analyticsTrackingPauses, analyticsVisitors, analyticsVisitorDays, analyticsUserDays, appUsers, adminActivity, db } from "@workspace/db";
import {
  GetPublicPlatformAnalyticsQueryParams, GetPublicPlatformAnalyticsResponse, GetAdminPlatformAnalyticsQueryParams,
  GetAdminPlatformAnalyticsResponse, UpdatePlatformAnalyticsSettingsBody, UpdatePlatformAnalyticsSettingsResponse,
  RecordPlatformVisitResponse,
} from "@workspace/api-zod";
import { requireAdmin } from "../lib/authz";
import { ensureAnalyticsSettings, readPlatformAnalytics } from "../lib/platform-analytics";
import { HttpError } from "../middlewares/errors";

const COOKIE = "alp_visitor";
const BOT = /bot|crawler|spider|headless|curl|wget|facebookexternalhit|slurp|lighthouse|monitoring/i;
export function createPlatformAnalyticsRouter(database: typeof db = db, clock = () => new Date()): IRouter {
  const router = Router();
  const publicReports = new Map<number, { expiresAt: number; data: Awaited<ReturnType<typeof readPlatformAnalytics>> }>();
  // Abuse throttle only; visitor deduplication and all measured data live in PostgreSQL.
  const bursts = new Map<string, { at: number; count: number }>();
  router.post("/analytics/visit", async (req, res): Promise<void> => {
    if (req.get("sec-fetch-site") === "cross-site") throw new HttpError(403, "ANALYTICS_ORIGIN_DENIED", "Visits must originate from this website.");
    if (req.get("dnt") === "1" || req.get("sec-gpc") === "1") {
      res.clearCookie(COOKIE, { path: "/", sameSite: "lax" });
      res.json(RecordPlatformVisitResponse.parse({ recorded: false, reason: "privacy_opt_out" })); return;
    }
    if (BOT.test(req.get("user-agent") ?? "") || !req.get("user-agent")) {
      res.json(RecordPlatformVisitResponse.parse({ recorded: false, reason: "bot" })); return;
    }
    const now = clock();
    const ipKey = createHash("sha256").update(req.ip ?? "unknown").digest("hex");
    const previous = bursts.get(ipKey);
    const burst = previous && previous.at > now.getTime() - 60_000 ? previous : { at: now.getTime(), count: 0 };
    if (++burst.count > 120) throw new HttpError(429, "ANALYTICS_RATE_LIMIT", "Too many visit requests. Retry after one minute.");
    if (bursts.size >= 10_000 && !bursts.has(ipKey)) bursts.delete(bursts.keys().next().value!);
    bursts.set(ipKey, burst);
    const settings = await ensureAnalyticsSettings(database);
    if (!settings.enabled) { res.json(RecordPlatformVisitResponse.parse({ recorded: false, reason: "disabled" })); return; }
    const raw = /(?:^|;\s*)alp_visitor=([^;]+)/.exec(req.get("cookie") ?? "")?.[1];
    const candidate = raw && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw) ? raw : null;
    const authId = getRequestAuth(req).userId;
    const [user] = authId ? await database.select({ id: appUsers.clerkUserId }).from(appUsers)
      .where(and(eq(appUsers.clerkUserId, authId), eq(appUsers.status, "active"))).limit(1) : [];
    const visitorId = await database.transaction(async (tx) => {
      const [currentSettings] = await tx.select().from(analyticsSettings).where(eq(analyticsSettings.id, "primary")).for("share");
      if (!currentSettings!.enabled) return null;
      const [known] = candidate ? await tx.select().from(analyticsVisitors).where(eq(analyticsVisitors.id, candidate)).limit(1) : [];
      const visitor = known ?? (await tx.insert(analyticsVisitors).values({ firstSeenAt: now, lastSeenAt: now }).returning())[0]!;
      if (known) await tx.update(analyticsVisitors).set({ lastSeenAt: now }).where(eq(analyticsVisitors.id, known.id));
      const day = now.toISOString().slice(0, 10);
      await tx.insert(analyticsVisitorDays).values({ visitorId: visitor.id, day }).onConflictDoNothing();
      if (user) await tx.insert(analyticsUserDays).values({ userId: user.id, day }).onConflictDoNothing();
      return visitor.id;
    });
    if (!visitorId) { res.json(RecordPlatformVisitResponse.parse({ recorded: false, reason: "disabled" })); return; }
    res.cookie(COOKIE, visitorId, { httpOnly: true, secure: req.secure || process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 365 * 86_400_000 });
    res.json(RecordPlatformVisitResponse.parse({ recorded: true, reason: "recorded" }));
  });
  router.get("/analytics/platform", async (req, res): Promise<void> => {
    const params = GetPublicPlatformAnalyticsQueryParams.safeParse({ ...req.query, days: typeof req.query.days === "string" ? Number(req.query.days) : req.query.days });
    if (!params.success) throw new HttpError(400, "ANALYTICS_FILTER_INVALID", "Select a valid period: 1, 7, 30 or 90 days.");
    const now = clock();
    const key = params.data.days ?? 7;
    let cached = publicReports.get(key);
    if (!cached || cached.expiresAt <= now.getTime()) {
      cached = { data: await readPlatformAnalytics(database, params.data, now), expiresAt: now.getTime() + 15_000 };
      publicReports.set(key, cached);
    }
    res.json(GetPublicPlatformAnalyticsResponse.parse(cached.data));
  });
  router.get("/admin/platform-analytics", async (req, res): Promise<void> => {
    await requireAdmin(req, database);
    const params = GetAdminPlatformAnalyticsQueryParams.safeParse({ ...req.query, days: typeof req.query.days === "string" ? Number(req.query.days) : req.query.days });
    if (!params.success) throw new HttpError(400, "ANALYTICS_FILTER_INVALID", "Select a valid period, UTC dates, and day, week or month grouping.");
    res.json(GetAdminPlatformAnalyticsResponse.parse(await readPlatformAnalytics(database, params.data, clock())));
  });
  router.put("/admin/platform-analytics/settings", async (req, res): Promise<void> => {
    const admin = await requireAdmin(req, database);
    const parsed = UpdatePlatformAnalyticsSettingsBody.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, "ANALYTICS_SETTINGS_INVALID", "Provide enabled as true or false.");
    const data = parsed.data;
    await ensureAnalyticsSettings(database);
    await database.transaction(async (tx) => {
      const [previous] = await tx.select().from(analyticsSettings).where(eq(analyticsSettings.id, "primary")).for("update");
      if (previous!.enabled && !data.enabled) await tx.insert(analyticsTrackingPauses).values({ startedAt: clock() });
      if (!previous!.enabled && data.enabled) await tx.update(analyticsTrackingPauses).set({ endedAt: clock() }).where(isNull(analyticsTrackingPauses.endedAt));
      await tx.update(analyticsSettings).set({ enabled: data.enabled, updatedAt: clock() }).where(eq(analyticsSettings.id, "primary"));
      await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: data.enabled ? "analytics.tracking_enabled" : "analytics.tracking_disabled", targetId: "primary" });
    });
    publicReports.clear();
    res.json(UpdatePlatformAnalyticsSettingsResponse.parse(data));
  });
  return router;
}
export default createPlatformAnalyticsRouter();
