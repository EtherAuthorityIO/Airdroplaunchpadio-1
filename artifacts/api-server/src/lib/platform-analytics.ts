import { sql } from "drizzle-orm";
import { analyticsSettings, db } from "@workspace/db";
import { calendarDateRange, calendarStatus, safePublicCalendarUrl } from "./airdrop-calendar";
import { HttpError } from "../middlewares/errors";

export function analyticsRange(input: { days?: number; from?: string; to?: string }, now: Date) {
  const today = now.toISOString().slice(0, 10);
  if (Boolean(input.from) !== Boolean(input.to)) throw new HttpError(400, "ANALYTICS_RANGE_INVALID", "Choose both the start and end date.");
  const to = input.to ?? today;
  const from = input.from ?? new Date(Date.parse(`${today}T00:00:00Z`) - ((input.days ?? 7) - 1) * 86_400_000).toISOString().slice(0, 10);
  const range = calendarDateRange(from, to);
  if (to > today) throw new HttpError(400, "ANALYTICS_RANGE_INVALID", "Reports cannot include future dates.");
  return { ...range, from, to };
}

export async function ensureAnalyticsSettings(database: typeof db) {
  await database.insert(analyticsSettings).values({ id: "primary" }).onConflictDoNothing();
  const [settings] = await database.select().from(analyticsSettings).limit(1);
  return settings!;
}

const emptyCounts = () => ({ visitors: 0, newVisitors: 0, returningVisitors: 0, newUsers: 0, activeUsers: 0, taskCompletions: 0, claimActivities: 0, verifiedClaims: 0, userActivity: 0 });
function numbers(row: Record<string, unknown>) {
  const result = emptyCounts();
  for (const key of Object.keys(result) as (keyof typeof result)[]) result[key] = Number(row[key] ?? 0);
  return result;
}
function bucket(date: string, interval: "day" | "week" | "month") {
  if (interval === "month") return `${date.slice(0, 7)}-01`;
  const d = new Date(`${date}T00:00:00Z`);
  if (interval === "week") d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7);
  return d.toISOString().slice(0, 10);
}

export async function readPlatformAnalytics(database: typeof db, input: { days?: number; from?: string; to?: string; interval?: "day" | "week" | "month" }, now = new Date()) {
  const { from, to, start, endExclusive } = analyticsRange(input, now);
  const interval = input.interval ?? "day";
  const settings = await ensureAnalyticsSettings(database);
  const result = await database.transaction(async (tx) => {
    const rows = await tx.execute(sql`
      WITH activity AS (
        SELECT d.day::timestamp AS happened, 'visitor' AS metric, d.visitor_id::text AS actor,
          (v.first_seen_at AT TIME ZONE 'UTC')::date = d.day AS is_new
        FROM analytics_visitor_days d JOIN analytics_visitors v ON v.id = d.visitor_id
        WHERE d.day BETWEEN ${from}::date AND ${to}::date
        UNION ALL
        SELECT day::timestamp, 'signed_visit', user_id, false FROM analytics_user_days
        WHERE day BETWEEN ${from}::date AND ${to}::date
        UNION ALL
        SELECT created_at AT TIME ZONE 'UTC', 'registration', clerk_user_id, false FROM app_users
        WHERE email_verified_at IS NOT NULL AND created_at >= ${start.toISOString()}::timestamptz AND created_at < ${endExclusive.toISOString()}::timestamptz
        UNION ALL
        SELECT completed_at AT TIME ZONE 'UTC', 'task', user_clerk_id, false FROM campaign_task_completions
        WHERE verification_status = 'verified'
          AND completed_at >= ${start.toISOString()}::timestamptz AND completed_at < ${endExclusive.toISOString()}::timestamptz
        UNION ALL
        SELECT created_at AT TIME ZONE 'UTC', 'claim', clerk_user_id, false FROM campaign_claim_attempts
        WHERE created_at >= ${start.toISOString()}::timestamptz AND created_at < ${endExclusive.toISOString()}::timestamptz
        UNION ALL
        SELECT verified_at AT TIME ZONE 'UTC', 'verified', clerk_user_id, false FROM campaign_claim_attempts
        WHERE status = 'verified' AND transaction_hash IS NOT NULL AND verified_at >= ${start.toISOString()}::timestamptz AND verified_at < ${endExclusive.toISOString()}::timestamptz
      ), bucketed AS (SELECT *, date_trunc(${interval}, happened) AS bucket FROM activity)
      SELECT to_char(bucket, 'YYYY-MM-DD') AS date,
        count(DISTINCT actor) FILTER (WHERE metric = 'visitor') AS visitors,
        count(DISTINCT actor) FILTER (WHERE metric = 'visitor' AND is_new) AS "newVisitors",
        count(DISTINCT actor) FILTER (WHERE metric = 'visitor') - count(DISTINCT actor) FILTER (WHERE metric = 'visitor' AND is_new) AS "returningVisitors",
        count(*) FILTER (WHERE metric = 'registration') AS "newUsers",
        count(DISTINCT actor) FILTER (WHERE metric NOT IN ('visitor', 'verified')) AS "activeUsers",
        count(*) FILTER (WHERE metric = 'task') AS "taskCompletions",
        count(*) FILTER (WHERE metric = 'claim') AS "claimActivities",
        count(*) FILTER (WHERE metric = 'verified') AS "verifiedClaims",
        count(*) FILTER (WHERE metric NOT IN ('visitor', 'verified')) AS "userActivity"
      FROM bucketed GROUP BY GROUPING SETS ((bucket), ())`);
    const totals = await tx.execute(sql`SELECT
      (SELECT count(*) FROM analytics_visitors) AS visitors,
      (SELECT count(*) FROM app_users WHERE email_verified_at IS NOT NULL) AS "registeredUsers",
      (SELECT count(*) FROM campaign_task_completions WHERE verification_status = 'verified') AS "taskCompletions",
      (SELECT count(*) FROM campaign_claim_attempts) AS "claimActivities",
      (SELECT count(*) FROM campaign_claim_attempts WHERE status = 'verified' AND verified_at IS NOT NULL AND transaction_hash IS NOT NULL) AS "verifiedClaims"`);
    const pauses = await tx.execute(sql`SELECT started_at, ended_at FROM analytics_tracking_pauses ORDER BY started_at`);
    const campaigns = await tx.execute(sql`SELECT c.is_enabled, c.status_override, c.calendar_claim_status, c.calendar_claim_url,
      c.published_snapshot->>'startsAt' AS starts, c.published_snapshot->>'endsAt' AS ends, m.completed_at
      FROM project_campaigns c LEFT JOIN projects p ON p.id = c.project_id LEFT JOIN campaign_funding_monitor m ON m.campaign_id = c.id
      WHERE c.published_snapshot IS NOT NULL AND c.is_locked = false AND
        (c.is_official = true OR (p.published_snapshot IS NOT NULL AND p.is_enabled = true AND p.is_publicly_visible = true AND p.is_locked = false))`);
    return { rows: rows.rows, totals: totals.rows[0]!, campaigns: campaigns.rows, pauses: pauses.rows };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });

  const points = new Map<string, ReturnType<typeof emptyCounts>>();
  for (let day = Date.parse(`${from}T00:00:00Z`); day < endExclusive.getTime(); day += 86_400_000) {
    points.set(bucket(new Date(day).toISOString().slice(0, 10), interval), emptyCounts());
  }
  let summary = emptyCounts();
  for (const row of result.rows) {
    if (row.date === null) summary = numbers(row);
    else points.set(String(row.date), numbers(row));
  }
  const campaigns = { total: result.campaigns.length, upcoming: 0, running: 0, inactive: 0, completed: 0, claimLive: 0 };
  for (const row of result.campaigns) {
    const state = calendarStatus({ startsAt: String(row.starts), endsAt: String(row.ends), enabled: row.is_enabled === true, statusOverride: row.status_override as string | null, exhausted: row.completed_at !== null }, now.getTime());
    campaigns[state === "complete" ? "completed" : state]++;
    if (row.calendar_claim_status === "live" && safePublicCalendarUrl(row.calendar_claim_url as string | null)) campaigns.claimLive++;
  }
  const totals = {
    visitors: Number(result.totals.visitors), registeredUsers: Number(result.totals.registeredUsers),
    taskCompletions: Number(result.totals.taskCompletions), claimActivities: Number(result.totals.claimActivities), verifiedClaims: Number(result.totals.verifiedClaims),
  };
  const coverage = (a: number, b: number): "none" | "partial" | "full" => {
    const end = Math.min(b, now.getTime());
    const begin = Math.max(a, settings.startedAt.getTime());
    if (begin >= end) return "none";
    let measured = end - begin;
    for (const pause of result.pauses) {
      measured -= Math.max(0, Math.min(end, pause.ended_at ? new Date(String(pause.ended_at)).getTime() : now.getTime()) - Math.max(begin, new Date(String(pause.started_at)).getTime()));
    }
    if (measured <= 0) return "none";
    return measured >= end - a ? "full" : "partial";
  };
  return {
    from, to, interval, timezone: "UTC" as const, generatedAt: now.toISOString(),
    trackingEnabled: settings.enabled, trackingStartedAt: settings.startedAt.toISOString(), trafficCoverage: coverage(start.getTime(), endExclusive.getTime()), summary, totals, campaigns,
    points: [...points].map(([date, counts]) => {
      const a = new Date(`${date}T00:00:00Z`);
      const b = new Date(a);
      if (interval === "month") b.setUTCMonth(b.getUTCMonth() + 1);
      else b.setUTCDate(b.getUTCDate() + (interval === "week" ? 7 : 1));
      const state = coverage(Math.max(start.getTime(), a.getTime()), Math.min(endExclusive.getTime(), b.getTime()));
      return { date, counts, trafficMeasured: state !== "none", trafficPartial: state === "partial" };
    }),
    definitions: [
      "Visitors are distinct first-party browser identifiers, not verified people. Cookie removal, another browser or device can count again; known bots and DNT/GPC opt-outs are excluded.",
      "Visitor history begins at trackingStartedAt. Earlier traffic is unknown, not measured zero; collection pauses when tracking is disabled. Registration, task and claim history uses existing records.",
      "New visitors first appeared in the selected period. Returning visitors appeared earlier; a browser is counted once per selected period. Daily unique counts must not be added to calculate period uniques.",
      "Active users are distinct registered accounts with a registration, observed signed-in visit, task completion or claim attempt during the period. Browsing history before tracking began is unavailable.",
      "User activity counts registrations, observed signed-in user-days, completed tasks and claim attempts. It is not a page-view count.",
      "Claim activities are attempts, including failed, cancelled and pending attempts. Only separately labelled verified claims have a verified timestamp, verified status and transaction hash.",
      "Campaign counts show the current publicly visible approved inventory, including the official campaign, independently of the activity date filter. Claim Live is an Admin-configured schedule, not blockchain verification.",
      "Reports use UTC. Weekly buckets start Monday; partial boundary weeks or months contain only dates inside the selected range. All-time totals are independent of the selected period.",
    ],
  };
}
