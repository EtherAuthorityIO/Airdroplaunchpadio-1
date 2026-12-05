import { Router, type IRouter } from "express";
import { and, asc, count, eq, gte, ilike, isNotNull, lt, or, sql, type SQL } from "drizzle-orm";
import {
  ListCalendarEventsQueryParams, ListCalendarEventsResponse,
  ListCalendarProjectsQueryParams, ListCalendarProjectsResponse,
  ListAdminCalendarCampaignsQueryParams, ListAdminCalendarCampaignsResponse,
  UpdateAdminCalendarCampaignParams, UpdateAdminCalendarCampaignBody, UpdateAdminCalendarCampaignResponse,
  RemoveAdminCalendarCampaignParams,
} from "@workspace/api-zod";
import { adminActivity, campaignFundingMonitor, db, projectCampaigns, projects } from "@workspace/db";
import { requireAdmin } from "../lib/authz";
import { HttpError } from "../middlewares/errors";
import { calendarDateRange, calendarStatus, safePublicCalendarUrl, secureCalendarUrl } from "../lib/airdrop-calendar";
import { readDiscoverySettings, getAdditionalNetworkForListing } from "../lib/discovery";

const starts = sql<Date>`(${projectCampaigns.publishedSnapshot}->>'startsAt')::timestamptz`;
const ends = sql<Date>`(${projectCampaigns.publishedSnapshot}->>'endsAt')::timestamptz`;
const status = sql<string>`CASE
 WHEN ${projectCampaigns.statusOverride} = 'inactive' THEN 'inactive'
 WHEN ${projectCampaigns.statusOverride} = 'complete' OR ${campaignFundingMonitor.completedAt} IS NOT NULL OR ${ends} <= now() THEN 'complete'
 WHEN ${projectCampaigns.isEnabled} = false THEN 'inactive'
 WHEN ${starts} > now() THEN 'upcoming' ELSE 'running' END`;

type Filters = ReturnType<typeof ListCalendarEventsQueryParams.parse>;
const searchValue = (value: string) => `%${value.replace(/[\\%_]/g, "\\$&")}%`;

function conditions(params?: Filters, adminSearch?: string) {
  const where: SQL[] = [
    eq(projectCampaigns.isOfficial, false),
    isNotNull(projectCampaigns.publishedSnapshot),
    isNotNull(projects.publishedSnapshot),
  ];
  const q = params?.q ?? adminSearch;
  if (q?.trim()) {
    const search = searchValue(q.trim());
    where.push(or(
      ilike(sql`${projects.publishedSnapshot}->>'name'`, search),
      ilike(sql`${projects.publishedSnapshot}->>'companyName'`, search),
      ilike(sql`${projectCampaigns.publishedSnapshot}->>'name'`, search),
    )!);
  }
  if (!params) return and(...where)!;
  const range = calendarDateRange(params.from, params.to);
  where.push(
    eq(projects.isEnabled, true), eq(projects.isPubliclyVisible, true), eq(projects.isLocked, false),
    eq(projectCampaigns.isLocked, false), eq(projectCampaigns.calendarEnabled, true),
  );
  if (params.dateField === "starting") where.push(gte(starts, range.start), lt(starts, range.endExclusive));
  else if (params.dateField === "ending") where.push(gte(ends, range.start), lt(ends, range.endExclusive));
  else where.push(lt(starts, range.endExclusive), gte(ends, range.start));
  if (params.status) where.push(eq(status, params.status));
  if (params.claimStatus) where.push(eq(projectCampaigns.calendarClaimStatus, params.claimStatus));
  if (params.network) where.push(eq(sql`${projectCampaigns.publishedSnapshot}->>'network'`, params.network));
  if (params.airdropType) where.push(eq(sql`${projectCampaigns.publishedSnapshot}->>'airdropType'`, params.airdropType));
  return and(...where)!;
}

const selection = { campaign: projectCampaigns, project: projects, exhausted: campaignFundingMonitor.completedAt };
type Joined = { campaign: typeof projectCampaigns.$inferSelect; project: typeof projects.$inferSelect; exhausted: Date | null };
function record(row: Joined) {
  const c = row.campaign.publishedSnapshot!;
  const p = row.project.publishedSnapshot!;
  const startsAt = String(c.startsAt);
  const endsAt = String(c.endsAt);
  return {
    campaignId: row.campaign.id, projectId: row.project.id,
    projectName: p.name, campaignName: String(c.name), companyName: p.companyName ?? null,
    website: safePublicCalendarUrl(p.website) ?? "",
    shortDescription: row.campaign.calendarShortDescription ?? String(c.description ?? p.description).slice(0, 300),
    startsAt, endsAt, network: String(c.network),
    airdropType: c.airdropType === "testnet" || c.airdropType === "mainnet" ? c.airdropType : null,
    statusOverride: row.campaign.statusOverride,
    status: calendarStatus({ startsAt, endsAt, statusOverride: row.campaign.statusOverride, enabled: row.campaign.isEnabled, exhausted: Boolean(row.exhausted) }),
    claimStatus: row.campaign.calendarClaimStatus,
    claimUrl: safePublicCalendarUrl(row.campaign.calendarClaimUrl),
    calendarEnabled: row.campaign.calendarEnabled,
    updatedAt: row.campaign.updatedAt.toISOString(),
  };
}

export function createAirdropCalendarRouter(database: typeof db = db): IRouter {
  const router = Router();
  const query = () => database.select(selection).from(projectCampaigns)
    .innerJoin(projects, eq(projectCampaigns.projectId, projects.id))
    .leftJoin(campaignFundingMonitor, eq(campaignFundingMonitor.campaignId, projectCampaigns.id));
  const totals = async (where: SQL) => {
    const [row] = await database.select({ total: count() }).from(projectCampaigns)
      .innerJoin(projects, eq(projectCampaigns.projectId, projects.id))
      .leftJoin(campaignFundingMonitor, eq(campaignFundingMonitor.campaignId, projectCampaigns.id)).where(where);
    return row?.total ?? 0;
  };
  router.get("/calendar/events", async (req, res): Promise<void> => {
    const parsed = ListCalendarEventsQueryParams.safeParse(req.query);
    if (!parsed.success) throw new HttpError(400, "INVALID_CALENDAR_FILTERS", "Provide valid calendar dates and filters.");
    const p = parsed.data;
    const rows = await query().where(conditions(p)).orderBy(asc(starts), asc(projectCampaigns.id));
    const items = rows.flatMap((row) => {
      const item = record(row);
      return (["starting", "ending"] as const).flatMap((kind) => {
        const date = new Date(kind === "starting" ? item.startsAt : item.endsAt).toISOString().slice(0, 10);
        if (date < p.from || date > p.to || (p.dateField !== "overlap" && p.dateField !== undefined && p.dateField !== kind)) return [];
        return [{ campaignId: item.campaignId, projectId: item.projectId, projectName: item.projectName,
          campaignName: item.campaignName, startsAt: item.startsAt, endsAt: item.endsAt,
          status: item.status, claimStatus: item.claimStatus, date, kind }];
      });
    });
    res.json(ListCalendarEventsResponse.parse({ items, timezone: "UTC" }));
  });
  router.get("/calendar/projects", async (req, res): Promise<void> => {
    const parsed = ListCalendarProjectsQueryParams.safeParse(req.query);
    if (!parsed.success) throw new HttpError(400, "INVALID_CALENDAR_FILTERS", "Provide valid calendar dates and filters.");
    const p = parsed.data;
    const where = conditions(p);
    const offset = p.offset ?? 0, limit = p.limit ?? 20;
    const [rows, total] = await Promise.all([
      query().where(where).orderBy(asc(projectCampaigns.displayOrder), asc(starts), asc(projectCampaigns.id)).limit(limit).offset(offset),
      totals(where),
    ]);
    res.json(ListCalendarProjectsResponse.parse({ items: rows.map(record), total, offset, limit }));
  });
  router.get("/admin/calendar/campaigns", async (req, res): Promise<void> => {
    await requireAdmin(req, database);
    const parsed = ListAdminCalendarCampaignsQueryParams.safeParse(req.query);
    if (!parsed.success) throw new HttpError(400, "INVALID_CALENDAR_FILTERS", "Provide valid search and pagination filters.");
    const p = parsed.data, where = conditions(undefined, p.q);
    const offset = p.offset ?? 0, limit = p.limit ?? 50;
    const [rows, total] = await Promise.all([
      query().where(where).orderBy(asc(projects.name), asc(projectCampaigns.id)).limit(limit).offset(offset),
      totals(where),
    ]);
    res.json(ListAdminCalendarCampaignsResponse.parse({ items: rows.map(record), total, offset, limit }));
  });
  router.put("/admin/calendar/campaigns/:campaignId", async (req, res): Promise<void> => {
    const admin = await requireAdmin(req, database);
    const params = UpdateAdminCalendarCampaignParams.safeParse(req.params);
    const body = UpdateAdminCalendarCampaignBody.safeParse(req.body);
    if (!params.success) throw new HttpError(404, "CALENDAR_CAMPAIGN_NOT_FOUND", "Campaign not found.");
    if (!body.success) throw new HttpError(400, "INVALID_CALENDAR_CAMPAIGN", "Complete all fields using valid dates, statuses, and HTTPS links.");
    const data = body.data;
    if (+new Date(data.endsAt) <= +new Date(data.startsAt)) throw new HttpError(400, "INVALID_CAMPAIGN_DATES", "Ending time must be after starting time.");
    if (![data.projectName, data.campaignName, data.shortDescription].every((s) => s.trim().length > 0)) {
      throw new HttpError(400, "INVALID_CALENDAR_CAMPAIGN", "Names and short information must not be blank.");
    }
    const website = secureCalendarUrl(data.website, "Website")!;
    const claimUrl = secureCalendarUrl(data.claimUrl, "Claim URL");
    if (data.claimStatus === "live" && !claimUrl) throw new HttpError(400, "CLAIM_URL_REQUIRED", "Configure the real claim URL before setting Claim Live.");
    const settings = await readDiscoverySettings(database);
    const network = getAdditionalNetworkForListing(data.network, settings.additionalNetworks);
    if (!network) throw new HttpError(400, "UNSUPPORTED_BLOCKCHAIN_NETWORK", "Choose a supported network.");
    await database.transaction(async (tx) => {
      const [campaign] = await tx.select().from(projectCampaigns).where(eq(projectCampaigns.id, params.data.campaignId)).for("update");
      if (!campaign?.publishedSnapshot || campaign.isOfficial || !campaign.projectId) {
        throw new HttpError(409, "CALENDAR_APPROVED_CAMPAIGN_REQUIRED", "Select an existing approved project campaign. Manage the official ALC campaign separately.");
      }
      const [project] = await tx.select().from(projects).where(eq(projects.id, campaign.projectId)).for("update");
      if (!project?.publishedSnapshot) throw new HttpError(409, "CALENDAR_APPROVED_PROJECT_REQUIRED", "The linked project must be approved first.");
      const published = { ...campaign.publishedSnapshot, name: data.campaignName.trim(), startsAt: data.startsAt,
        endsAt: data.endsAt, network: network.name, airdropType: data.airdropType };
      await tx.update(projectCampaigns).set({
        name: data.campaignName.trim(), startsAt: new Date(data.startsAt), endsAt: new Date(data.endsAt),
        network: network.name, airdropType: data.airdropType, statusOverride: data.statusOverride,
        calendarEnabled: data.calendarEnabled, calendarClaimStatus: data.claimStatus, calendarClaimUrl: claimUrl,
        calendarShortDescription: data.shortDescription.trim(), publishedSnapshot: published, updatedAt: new Date(),
      }).where(eq(projectCampaigns.id, campaign.id));
      await tx.update(projects).set({
        name: data.projectName.trim(), website,
        publishedSnapshot: { ...project.publishedSnapshot, name: data.projectName.trim(), website },
        updatedAt: new Date(),
      }).where(eq(projects.id, project.id));
      // An explicit Admin edit publishes only these fields; pending owner changes stay private.
      await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "calendar_campaign_updated", targetId: campaign.id });
    });
    const [updated] = await query().where(eq(projectCampaigns.id, params.data.campaignId));
    res.json(UpdateAdminCalendarCampaignResponse.parse(record(updated!)));
  });
  router.delete("/admin/calendar/campaigns/:campaignId", async (req, res): Promise<void> => {
    const admin = await requireAdmin(req, database);
    const params = RemoveAdminCalendarCampaignParams.safeParse(req.params);
    if (!params.success) throw new HttpError(404, "CALENDAR_CAMPAIGN_NOT_FOUND", "Campaign not found.");
    await database.transaction(async (tx) => {
      const [saved] = await tx.update(projectCampaigns).set({ calendarEnabled: false, updatedAt: new Date() })
        .where(and(eq(projectCampaigns.id, params.data.campaignId), eq(projectCampaigns.isOfficial, false), isNotNull(projectCampaigns.publishedSnapshot))).returning();
      if (!saved) throw new HttpError(404, "CALENDAR_CAMPAIGN_NOT_FOUND", "Approved campaign not found.");
      await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "calendar_campaign_removed", targetId: saved.id });
    });
    res.sendStatus(204);
  });
  return router;
}
export default createAirdropCalendarRouter();
