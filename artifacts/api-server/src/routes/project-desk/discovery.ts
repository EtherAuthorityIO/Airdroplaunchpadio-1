import { Router, type IRouter } from "express";
import { getAuth } from "@clerk/express";
import { canRecordCommunityPageVisit, recordCommunityPageVisit } from "../../lib/community-page-activity";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNotNull,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import {
  GetAdminDiscoveryAnalyticsResponse,
  GetAdminDiscoveryOrderResponse,
  GetAdminDiscoverySettingsResponse,
  GetDiscoveryConfigResponse,
  GetMyProjectAnalyticsParams,
  GetMyProjectAnalyticsResponse,
  GetPublicProjectDetailParams,
  GetPublicProjectDetailResponse,
  ListDiscoveryCampaignsQueryParams,
  ListDiscoveryCampaignsResponse,
  RecordProjectViewParams,
  RecordProjectViewResponse,
  SetProjectLikeBody,
  SetProjectLikeParams,
  SetProjectLikeResponse,
  UpdateAdminCampaignDiscoverySettingsBody,
  UpdateAdminCampaignDiscoverySettingsParams,
  UpdateAdminCampaignDiscoverySettingsResponse,
  UpdateAdminDiscoveryOrderBody,
  UpdateAdminDiscoveryOrderResponse,
  UpdateAdminDiscoverySettingsBody,
  UpdateAdminDiscoverySettingsResponse,
  UpdateAdminProjectDiscoverySettingsBody,
  UpdateAdminProjectDiscoverySettingsParams,
  UpdateAdminProjectDiscoverySettingsResponse,
} from "@workspace/api-zod";
import {
  adminActivity,
  campaignClaimAttempts,
  campaignClaimTaskItems,
  campaignFundingMonitor,
  campaignReferralRewards,
  campaignTaskCompletions,
  db,
  discoveryRankingHistory,
  platformSettings,
  projectCampaigns,
  projectLikes,
  projects,
  projectViews,
} from "@workspace/db";
import { requireAccount, requireAdmin } from "../../lib/authz";
import { BLOCKCHAIN_NETWORKS, requireBlockchainAdapter } from "../../lib/blockchain";
import {
  DEFAULT_DISCOVERY_LABELS,
  DEFAULT_DISCOVERY_SECTIONS,
  discoveryTextPreview,
  getAdditionalNetworkForListing,
  getDiscoveryStatus,
  isUniqueAdditionalNetworkList,
  isValidRankingWeights,
  normalizeName,
  readDiscoverySettings,
  toDiscoverySort,
} from "../../lib/discovery";
import { sumTokenAmounts } from "../../lib/campaign-tasks";
import { HttpError } from "../../middlewares/errors";

const router: IRouter = Router();

const projectNameExpr = sql<string>`COALESCE(NULLIF(${projects.publishedSnapshot}->>'name', ''), ${projects.name})`;
const projectCompanyExpr = sql<string | null>`${projects.publishedSnapshot}->>'companyName'`;
const projectCategoryExpr = sql<string | null>`${projects.publishedSnapshot}->>'category'`;
const projectTokenNameExpr = sql<string>`COALESCE(NULLIF(${projects.publishedSnapshot}->>'tokenName', ''), ${projects.tokenName})`;
const projectTokenSymbolExpr = sql<string>`COALESCE(NULLIF(${projects.publishedSnapshot}->>'tokenSymbol', ''), ${projects.tokenSymbol})`;
const campaignNameExpr = sql<string>`COALESCE(NULLIF(${projectCampaigns.publishedSnapshot}->>'name', ''), ${projectCampaigns.name})`;
const campaignDescriptionExpr = sql<string>`COALESCE(${projectCampaigns.publishedSnapshot}->>'description', '')`;
const campaignNetworkExpr = sql<string>`COALESCE(${projectCampaigns.publishedSnapshot}->>'network', ${projectCampaigns.network})`;
const campaignTypeExpr = sql<string | null>`${projectCampaigns.publishedSnapshot}->>'airdropType'`;
const campaignStartExpr = sql<Date>`COALESCE(NULLIF(${projectCampaigns.publishedSnapshot}->>'startsAt', '')::timestamptz, ${projectCampaigns.startsAt})`;
const campaignEndExpr = sql<Date>`COALESCE(NULLIF(${projectCampaigns.publishedSnapshot}->>'endsAt', '')::timestamptz, ${projectCampaigns.endsAt})`;
const campaignTasksExpr = sql`COALESCE(${projectCampaigns.publishedSnapshot}->'tasks', '[]'::jsonb)`;
const taskCountExpr = sql<number>`jsonb_array_length(${campaignTasksExpr})`;
const taskRewardExpr = sql<string>`COALESCE((
  SELECT SUM(NULLIF(task.value->>'rewardAmount', '')::numeric)
  FROM jsonb_array_elements(${campaignTasksExpr}) AS task(value)
), 0)::text`;
const referralRewardExpr = sql<string>`COALESCE(NULLIF(${projectCampaigns.publishedSnapshot}->>'referralRewardAmount', '')::numeric, 0)::text`;
const totalRewardExpr = sql<string>`(${taskRewardExpr})::numeric + (${referralRewardExpr})::numeric`;
const campaignAddressExpr = sql<string | null>`${projectCampaigns.publishedSnapshot}->>'campaignContractAddress'`;
const tokenAddressExpr = sql<string | null>`${projects.publishedSnapshot}->>'tokenContractAddress'`;
const statusExpr = sql<string>`CASE
  WHEN ${projectCampaigns.statusOverride} = 'inactive' THEN 'inactive'
  WHEN ${projectCampaigns.statusOverride} = 'complete'
    OR ${campaignFundingMonitor.completedAt} IS NOT NULL
    OR ${campaignEndExpr} <= now() THEN 'complete'
  WHEN ${projectCampaigns.isEnabled} = false THEN 'inactive'
  WHEN ${campaignStartExpr} > now() THEN 'upcoming'
  ELSE 'running'
END`;

const participantsExpr = sql<number>`(
  SELECT COUNT(DISTINCT completion.user_clerk_id)
  FROM campaign_task_completions completion
  WHERE completion.campaign_id = ${projectCampaigns.id}
    AND completion.verification_status = 'verified'
)`;
const taskCompletionsExpr = sql<number>`(
  SELECT COUNT(*)
  FROM campaign_task_completions completion
  WHERE completion.campaign_id = ${projectCampaigns.id}
    AND completion.verification_status = 'verified'
)`;
const successfulClaimsExpr = sql<number>`(
  SELECT COUNT(*)
  FROM campaign_claim_attempts claim
  WHERE claim.campaign_id = ${projectCampaigns.id}
    AND claim.status = 'verified'
)`;
const likesExpr = sql<number>`(
  SELECT COUNT(*)
  FROM project_likes liked
  WHERE liked.project_id = ${projects.id}
)`;
const visitorsExpr = sql<number>`(
  SELECT COUNT(*)
  FROM project_views viewed
  WHERE viewed.project_id = ${projects.id}
)`;
const recentActivityExpr = sql<number>`(
  SELECT COUNT(*) FROM campaign_task_completions completion
  WHERE completion.campaign_id = ${projectCampaigns.id}
    AND completion.verification_status = 'verified'
    AND completion.completed_at >= now() - interval '7 days'
) + (
  SELECT COUNT(*) FROM campaign_claim_attempts claim
  WHERE claim.campaign_id = ${projectCampaigns.id}
    AND claim.status = 'verified'
    AND claim.verified_at >= now() - interval '7 days'
) + (
  SELECT COUNT(*) FROM project_likes liked
  WHERE liked.project_id = ${projects.id}
    AND liked.created_at >= now() - interval '7 days'
)`;

type DiscoveryParams = ReturnType<typeof ListDiscoveryCampaignsQueryParams.parse>;

const discoveryDateFilterKeys = ["startFrom", "startTo", "endFrom", "endTo"] as const;
const discoveryArrayFilterKeys = ["airdropTypes", "networks", "categories"] as const;

function normalizeDiscoveryQueryParameters(query: Record<string, unknown>): Record<string, unknown> {
  const normalized = { ...query };
  for (const key of discoveryArrayFilterKeys) {
    const value = normalized[key];
    if (typeof value === "string") normalized[key] = [value];
  }
  for (const key of discoveryDateFilterKeys) {
    const value = normalized[key];
    if (typeof value !== "string") continue;
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) normalized[key] = date;
  }
  return normalized;
}

function escapeSearch(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

function sectionForQuery(params: DiscoveryParams, settings: Awaited<ReturnType<typeof readDiscoverySettings>>) {
  if (!params.section) return undefined;
  return settings.sections.find((section) => section.key === params.section);
}

function resolveSectionStatus(section: string | undefined): DiscoveryParams["status"] | undefined {
  if (section === "upcoming" || section === "running" || section === "complete") return section;
  return undefined;
}

function claimAvailability(row: {
  campaignContractAddress: string | null;
  tokenContractAddress: string | null;
  network: string;
  status: string;
  funding: typeof campaignFundingMonitor.$inferSelect | null;
}): "available" | "not_available" | "contract_not_configured" | "network_integration_required" {
  if (!row.campaignContractAddress?.trim() || !row.tokenContractAddress?.trim()) {
    return "contract_not_configured";
  }
  if (row.status !== "running" || row.funding?.balanceStatus !== "connected" || Number(row.funding.remainingTokenBalance ?? 0) <= 0) {
    return "not_available";
  }
  try {
    requireBlockchainAdapter(row.network);
    return "available";
  } catch {
    return "network_integration_required";
  }
}

function sortExpressions(
  params: DiscoveryParams,
  settings: Awaited<ReturnType<typeof readDiscoverySettings>>,
  weights = settings.rankingWeights,
): SQL[] {
  const sectionSort = params.section
    ? settings.sections.find((section) => section.key === params.section)?.sort
    : undefined;
  const sort = toDiscoverySort(params.sort ?? sectionSort);
  const popularityScore = sql<number>`(${participantsExpr} + ${likesExpr} + ${visitorsExpr} + ${taskCompletionsExpr})`;
  const weightedScore = sql<number>`(
    ln(1 + (${participantsExpr})::numeric) * ${weights.participants}
    + ln(1 + (${likesExpr})::numeric) * ${weights.likes}
    + ln(1 + (${visitorsExpr})::numeric) * ${weights.uniqueVisitors}
    + ln(1 + (${taskCompletionsExpr})::numeric) * ${weights.completedTasks}
    + ln(1 + (${recentActivityExpr})::numeric) * ${weights.recentActivity}
    + ln(1 + (${popularityScore})::numeric) * ${weights.popularity}
    + CASE WHEN ${projects.isVerified} THEN ${weights.verifiedStatus} ELSE 0 END
  )`;
  const rewardFirst = desc(totalRewardExpr);
  const earlierListing = asc(projectCampaigns.createdAt);
  const campaignManual = asc(projectCampaigns.displayOrder);

  if (sort === "latest") return [desc(projects.createdAt), rewardFirst, asc(projectCampaigns.createdAt)];
  if (sort === "recently_added") return [desc(projectCampaigns.createdAt), rewardFirst];
  if (sort === "recently_updated") return [desc(projects.updatedAt), desc(projectCampaigns.updatedAt)];
  if (sort === "participants") return [desc(participantsExpr), earlierListing, rewardFirst];
  if (sort === "completions") return [desc(taskCompletionsExpr), earlierListing, rewardFirst];
  if (sort === "most_liked") return [desc(likesExpr), earlierListing, rewardFirst];
  if (sort === "popular") return [desc(popularityScore), desc(likesExpr), earlierListing, rewardFirst];
  if (sort === "highest_rewards") return [desc(totalRewardExpr), earlierListing];
  if (sort === "lowest_rewards") return [asc(totalRewardExpr), earlierListing];
  if (sort === "hot") return [desc(recentActivityExpr), desc(likesExpr), earlierListing, rewardFirst];
  if (sort === "trending") return [desc(weightedScore), desc(recentActivityExpr), earlierListing, rewardFirst];
  if (sort === "featured") return [desc(projects.isFeatured), desc(weightedScore), earlierListing, rewardFirst];
  if (settings.campaignSortMode === "manual") {
    return [campaignManual, asc(projects.displayOrder), earlierListing, rewardFirst];
  }
  if (settings.rankingMode === "manual") {
    return [asc(projects.displayOrder), campaignManual, earlierListing, rewardFirst];
  }
  if (settings.rankingMode === "hybrid") {
    return [
      desc(projectCampaigns.isPinned),
      desc(projects.isPinned),
      asc(projects.displayOrder),
      desc(weightedScore),
      earlierListing,
      rewardFirst,
    ];
  }
  return [desc(projects.isPinned), desc(projectCampaigns.isPinned), desc(weightedScore), earlierListing, rewardFirst];
}

function makeFilters(params: DiscoveryParams, settings: Awaited<ReturnType<typeof readDiscoverySettings>>, projectId?: string) {
  const filters: SQL[] = [
    eq(projects.isEnabled, true),
    eq(projects.isPubliclyVisible, true),
    eq(projects.isLocked, false),
    isNotNull(projects.publishedSnapshot),
    eq(projectCampaigns.isOfficial, false),
    isNotNull(projectCampaigns.publishedSnapshot),
  ];
  if (projectId) filters.push(eq(projects.id, projectId));

  const section = sectionForQuery(params, settings);
  if (params.section && !section?.enabled) filters.push(sql`false`);
  const status = params.status ?? resolveSectionStatus(params.section);
  if (status) filters.push(eq(statusExpr, status));
  if (params.section === "featured") filters.push(eq(projects.isFeatured, true));
  if (params.section === "claim_live") {
    filters.push(eq(statusExpr, "running"));
  }
  if (params.verified !== undefined) filters.push(eq(projects.isVerified, params.verified));
  if (params.featured !== undefined) filters.push(eq(projects.isFeatured, params.featured));
  if (params.airdropTypes?.length) filters.push(inArray(campaignTypeExpr, params.airdropTypes));
  if (params.categories?.length) filters.push(inArray(projectCategoryExpr, params.categories));
  if (params.company) filters.push(ilike(projectCompanyExpr, `%${escapeSearch(params.company)}%`));
  if (params.projectName) filters.push(ilike(projectNameExpr, `%${escapeSearch(params.projectName)}%`));
  if (params.token) {
    const pattern = `%${escapeSearch(params.token)}%`;
    filters.push(or(ilike(projectTokenNameExpr, pattern), ilike(projectTokenSymbolExpr, pattern))!);
  }
  if (params.tokenSymbol) filters.push(ilike(projectTokenSymbolExpr, `%${escapeSearch(params.tokenSymbol)}%`));

  if (params.networks?.length) {
    const networkNames = params.networks.flatMap((requested) => {
      const resolved = getAdditionalNetworkForListing(requested, settings.additionalNetworks);
      return resolved ? [resolved.name] : [];
    });
    filters.push(networkNames.length
      ? inArray(sql<string>`lower(${campaignNetworkExpr})`, networkNames.map((network) => network.toLocaleLowerCase()))
      : sql`false`);
  }

  if (params.q?.trim()) {
    const pattern = `%${escapeSearch(params.q.trim())}%`;
    filters.push(or(
      ilike(projectNameExpr, pattern),
      ilike(projectCompanyExpr, pattern),
      ilike(projectCategoryExpr, pattern),
      ilike(projectTokenNameExpr, pattern),
      ilike(projectTokenSymbolExpr, pattern),
      ilike(campaignNameExpr, pattern),
      ilike(campaignDescriptionExpr, pattern),
      ilike(campaignNetworkExpr, pattern),
    )!);
  }

  if (params.activeTasks) {
    filters.push(gt(taskCountExpr, 0), eq(statusExpr, "running"));
  }
  if (params.tokenRewards) filters.push(gt(totalRewardExpr, "0"));
  if (params.availableRewards) filters.push(gt(campaignFundingMonitor.remainingTokenBalance, "0"));
  if (params.minimumReward) filters.push(gte(totalRewardExpr, params.minimumReward));
  if (params.maximumReward) filters.push(lte(totalRewardExpr, params.maximumReward));

  const now = new Date();
  const day = 24 * 60 * 60 * 1000;
  const startWindow = params.startPreset === "starting_soon"
    ? [now, new Date(now.getTime() + day)]
    : params.startPreset === "just_started"
      ? [new Date(now.getTime() - day), now]
      : params.startPreset === "recently_started"
        ? [new Date(now.getTime() - 7 * day), now]
        : null;
  const endWindow = params.endPreset === "ending_soon"
    ? [now, new Date(now.getTime() + day)]
    : params.endPreset === "near_to_close"
      ? [now, new Date(now.getTime() + 3 * day)]
      : params.endPreset === "ending_today"
        ? [now, new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))]
        : null;
  if (startWindow) filters.push(gte(campaignStartExpr, startWindow[0]), lte(campaignStartExpr, startWindow[1]));
  if (params.startFrom) filters.push(gte(campaignStartExpr, params.startFrom));
  if (params.startTo) filters.push(lte(campaignStartExpr, params.startTo));
  if (endWindow) filters.push(gte(campaignEndExpr, endWindow[0]), lte(campaignEndExpr, endWindow[1]));
  if (params.endFrom) filters.push(gte(campaignEndExpr, params.endFrom));
  if (params.endTo) filters.push(lte(campaignEndExpr, params.endTo));

  if (params.claimLive || params.section === "claim_live") {
    const readyNetworks = BLOCKCHAIN_NETWORKS.flatMap((network) => {
      try {
        requireBlockchainAdapter(network.id);
        return [network.name.toLocaleLowerCase()];
      } catch {
        return [];
      }
    });
    filters.push(
      eq(statusExpr, "running"),
      sql`${campaignAddressExpr} IS NOT NULL AND length(trim(${campaignAddressExpr})) > 0`,
      sql`${tokenAddressExpr} IS NOT NULL AND length(trim(${tokenAddressExpr})) > 0`,
      eq(campaignFundingMonitor.balanceStatus, "connected"),
      gt(campaignFundingMonitor.remainingTokenBalance, "0"),
      readyNetworks.length
        ? inArray(sql<string>`lower(${campaignNetworkExpr})`, readyNetworks)
        : sql`false`,
    );
  }
  return filters;
}

async function queryDiscoveryRows(
  params: DiscoveryParams,
  settings: Awaited<ReturnType<typeof readDiscoverySettings>>,
  options: { projectId?: string; viewerId?: string; all?: boolean } = {},
) {
  const filters = makeFilters(params, settings, options.projectId);
  const where = and(...filters);
  const section = sectionForQuery(params, settings);
  const pageSize = options.all
    ? undefined
    : section
      ? Math.min(params.pageSize, section.projectLimit)
      : params.pageSize;
  const base = db.select({
    project: projects,
    campaign: projectCampaigns,
    funding: campaignFundingMonitor,
    startAt: campaignStartExpr,
    endAt: campaignEndExpr,
    network: campaignNetworkExpr,
    airdropType: campaignTypeExpr,
    taskCount: taskCountExpr,
    taskRewardAmount: taskRewardExpr,
    referralRewardAmount: referralRewardExpr,
    campaignContractAddress: campaignAddressExpr,
    tokenContractAddress: tokenAddressExpr,
    participants: participantsExpr,
    uniqueVisitors: visitorsExpr,
    likes: likesExpr,
    taskCompletions: taskCompletionsExpr,
    successfulClaims: successfulClaimsExpr,
    recentActivity: recentActivityExpr,
    totalReward: totalRewardExpr,
    status: statusExpr,
  }).from(projectCampaigns)
    .innerJoin(projects, eq(projects.id, projectCampaigns.projectId))
    .leftJoin(campaignFundingMonitor, eq(campaignFundingMonitor.campaignId, projectCampaigns.id))
    .where(where)
    .orderBy(...sortExpressions(params, settings));

  const total = await db.select({ value: count() })
    .from(projectCampaigns)
    .innerJoin(projects, eq(projects.id, projectCampaigns.projectId))
    .leftJoin(campaignFundingMonitor, eq(campaignFundingMonitor.campaignId, projectCampaigns.id))
    .where(where);

  let rows = options.all
    ? await base
    : await base.limit(pageSize!).offset((params.page - 1) * pageSize!);
  const totalCount = Number(total[0]?.value ?? 0);

  const viewerId = options.viewerId;
  const projectIds = [...new Set(rows.map((row) => row.project.id))];
  const likedIds = viewerId && projectIds.length
    ? new Set((await db.select({ projectId: projectLikes.projectId }).from(projectLikes)
      .where(and(inArray(projectLikes.projectId, projectIds), eq(projectLikes.userId, viewerId))))
      .map((row) => row.projectId))
    : new Set<string>();

  return {
    rows,
    likedIds,
    page: params.page,
    pageSize: pageSize ?? rows.length,
    total: totalCount,
  };
}

function countValue(value: unknown): number {
  const numberValue = Number(value ?? 0);
  return Number.isFinite(numberValue) ? Math.max(0, Math.trunc(numberValue)) : 0;
}

function publicProjectSummary(
  project: typeof projects.$inferSelect,
  liked: boolean,
  likeCount: unknown,
  settings: Awaited<ReturnType<typeof readDiscoverySettings>>,
  includeDetails = false,
) {
  const snapshot = project.publishedSnapshot;
  if (!snapshot) return null;
  const description = snapshot.description;
  return {
    id: project.id,
    name: snapshot.name,
    description: includeDetails ? description : discoveryTextPreview(description),
    companyName: snapshot.companyName ?? null,
    category: snapshot.category ?? null,
    logoPath: snapshot.logoPath ?? null,
    bannerPath: includeDetails ? snapshot.bannerPath ?? null : null,
    projectImages: includeDetails ? snapshot.projectImages ?? [] : [],
    projectDocuments: includeDetails
      ? (snapshot.projectDocuments ?? []).map(({ id, fileName, size }) => ({ id, fileName, size }))
      : [],
    tokenName: snapshot.tokenName,
    tokenSymbol: snapshot.tokenSymbol,
    tokenDetails: includeDetails ? snapshot.tokenDetails : '',
    tokenDeployed: snapshot.tokenDeployed ?? Boolean(snapshot.tokenContractAddress?.trim()),
    tokenContractAddress: includeDetails ? snapshot.tokenContractAddress ?? null : null,
    network: snapshot.network,
    smartContractDetails: includeDetails ? snapshot.smartContractDetails : '',
    website: includeDetails ? snapshot.website : '',
    documentationUrl: includeDetails ? snapshot.documentationUrl ?? null : null,
    socialLinks: includeDetails ? snapshot.socialLinks ?? [] : [],
    isFeatured: project.isFeatured,
    isVerified: project.isVerified,
    adminLabels: project.adminLabels.filter((key) => settings.labels.some((label) => label.key === key && label.enabled)),
    likedByViewer: liked,
    likeCount: countValue(likeCount),
    listedAt: project.createdAt,
    updatedAt: project.updatedAt,
  };
}

function makeCampaignItem(
  row: Awaited<ReturnType<typeof queryDiscoveryRows>>["rows"][number],
  liked: boolean,
  settings: Awaited<ReturnType<typeof readDiscoverySettings>>,
  includeDetails = false,
) {
  const projectSummary = publicProjectSummary(row.project, liked, row.likes, settings, includeDetails);
  const snapshot = row.campaign.publishedSnapshot as Record<string, unknown> | null;
  if (!projectSummary || !snapshot) return null;
  const tasks = includeDetails && Array.isArray(snapshot.tasks) ? snapshot.tasks as typeof row.campaign.tasks : [];
  const status = row.status as "upcoming" | "running" | "inactive" | "complete";
  const taskRewardAmount = sumTokenAmounts(tasks.map((task) => task.rewardAmount));
  const referralRewardAmount = String(snapshot.referralRewardAmount ?? "0");
  const totalRewardPerParticipant = sumTokenAmounts([taskRewardAmount, referralRewardAmount]);
  const availability = claimAvailability({
    campaignContractAddress: row.campaignContractAddress,
    tokenContractAddress: row.tokenContractAddress,
    network: String(row.network),
    status,
    funding: row.funding,
  });
  const enabledManualLabels = new Set(settings.labels
    .filter((label) => label.enabled && label.assignment === "manual")
    .map((label) => label.key));
  const enabledAutomaticLabels = new Set(settings.labels
    .filter((label) => label.enabled && label.assignment === "automatic")
    .map((label) => label.key));
  const manualLabels = [
    ...projectSummary.adminLabels,
    ...row.campaign.adminLabels,
  ].filter((key) => enabledManualLabels.has(key));
  const autoLabels = [
    row.airdropType === "testnet" ? "testnet" : null,
    row.airdropType === "mainnet" ? "mainnet" : null,
    status === "upcoming" ? "upcoming" : null,
    availability === "available" ? "claim_live" : null,
    countValue(row.recentActivity) > 0 ? "hot" : null,
    countValue(row.recentActivity) > 0 && countValue(row.taskCompletions) > 0 ? "trending" : null,
    Date.now() - row.project.createdAt.getTime() <= 7 * 24 * 60 * 60 * 1000 ? "latest" : null,
  ].filter((label): label is string => label !== null && enabledAutomaticLabels.has(label));

  return {
    project: {
      ...projectSummary,
      adminLabels: [...new Set([...manualLabels, ...autoLabels])],
    },
    campaign: {
      id: row.campaign.id,
      name: String(snapshot.name ?? row.campaign.name),
       description: includeDetails ? String(snapshot.description ?? "") : discoveryTextPreview(String(snapshot.description ?? "")),
      startsAt: row.startAt,
      endsAt: row.endAt,
      network: String(row.network),
      airdropType: row.airdropType === "testnet" || row.airdropType === "mainnet" ? row.airdropType : null,
      tokenSymbol: projectSummary.tokenSymbol,
      tasks,
      referralRewardAmount,
       referralRewardDetails: includeDetails && typeof snapshot.referralRewardDetails === "string" ? snapshot.referralRewardDetails : null,
       tokenDistributionDetails: includeDetails ? String(snapshot.tokenDistributionDetails ?? "") : "",
      gasPayer: snapshot.gasPayer === "project_owner" ? "project_owner" : "user",
      discoveryStatus: status,
      statusOverride: row.campaign.statusOverride,
      fundingExhausted: row.funding?.completedAt !== null && row.funding?.completedAt !== undefined,
      displayOrder: row.campaign.displayOrder,
      isPinned: row.campaign.isPinned,
      adminLabels: [...new Set([...row.campaign.adminLabels, ...autoLabels])],
      totalRewardPerParticipant,
      taskRewardAllocation: taskRewardAmount,
      referralRewardAllocation: referralRewardAmount,
      totalAllocatedTokens: row.funding?.totalAllocatedTokens ?? null,
      availableRewards: row.funding?.remainingTokenBalance ?? null,
      claimAvailability: availability,
    },
    metrics: {
      participants: countValue(row.participants),
      uniqueVisitors: countValue(row.uniqueVisitors),
      likes: countValue(row.likes),
      taskCompletions: countValue(row.taskCompletions),
      successfulClaims: countValue(row.successfulClaims),
    },
  };
}

function publicProjectMetrics(rows: Awaited<ReturnType<typeof queryDiscoveryRows>>["rows"], projectId: string) {
  const selected = rows.filter((row) => row.project.id === projectId);
  const first = selected[0];
  const total = (column: "participants" | "uniqueVisitors" | "likes" | "taskCompletions" | "successfulClaims") =>
    selected.reduce((sum, row) => sum + countValue(row[column]), 0);
  const distributed = selected.flatMap((row) => row.funding?.totalDistributedTokens ? [row.funding.totalDistributedTokens] : []);
  return {
    projectId,
    participants: total("participants"),
    uniqueVisitors: first ? countValue(first.uniqueVisitors) : 0,
    likes: first ? countValue(first.likes) : 0,
    taskCompletions: total("taskCompletions"),
    successfulClaims: total("successfulClaims"),
    taskRewardsAllocated: null,
    referralRewardsAccrued: null,
    totalRewardsClaimed: distributed.length ? sumTokenAmounts(distributed) : null,
    remainingRewardBalance: null,
    engagementLastSevenDays: selected.reduce((sum, row) => sum + countValue(row.recentActivity), 0),
    generatedAt: new Date(),
  };
}

async function getProjectAnalytics(projectId: string) {
  const project = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!project[0]) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  const settings = await readDiscoverySettings();
  const params = ListDiscoveryCampaignsQueryParams.parse({ page: 1, pageSize: 50 });
  const results = await queryDiscoveryRows(params, settings, { projectId, all: true });
  const summary = publicProjectMetrics(results.rows, projectId);
  const campaignIds = results.rows.map((row) => row.campaign.id);
  if (!campaignIds.length) return summary;
  const recentSince = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [taskItems, referralRewards, verifiedClaims, balances, recentCompletions, recentClaims, recentLikes] = await Promise.all([
    db.select({ rewardAmount: campaignClaimTaskItems.rewardAmount })
      .from(campaignClaimTaskItems)
      .innerJoin(campaignClaimAttempts, eq(campaignClaimTaskItems.attemptId, campaignClaimAttempts.id))
      .where(and(
        inArray(campaignClaimAttempts.campaignId, campaignIds),
        inArray(campaignClaimTaskItems.status, ["reserved", "claimed"]),
        inArray(campaignClaimAttempts.status, ["submitted", "verifying", "verified"]),
      )),
    db.select({ rewardAmount: campaignReferralRewards.rewardAmount })
      .from(campaignReferralRewards)
      .innerJoin(campaignTaskCompletions, eq(campaignTaskCompletions.id, campaignReferralRewards.sourceCompletionId))
      .where(and(
        inArray(campaignReferralRewards.campaignId, campaignIds),
        eq(campaignReferralRewards.status, "accrued"),
        eq(campaignTaskCompletions.verificationStatus, "verified"),
      )),
    db.select({ rewardAmount: campaignClaimAttempts.rewardAmount })
      .from(campaignClaimAttempts)
      .where(and(
        inArray(campaignClaimAttempts.campaignId, campaignIds),
        eq(campaignClaimAttempts.status, "verified"),
      )),
    db.select({ remainingTokenBalance: campaignFundingMonitor.remainingTokenBalance })
      .from(campaignFundingMonitor)
      .where(and(
        inArray(campaignFundingMonitor.campaignId, campaignIds),
        isNotNull(campaignFundingMonitor.remainingTokenBalance),
      )),
    db.select({ value: count() })
      .from(campaignTaskCompletions)
      .innerJoin(projectCampaigns, eq(projectCampaigns.id, campaignTaskCompletions.campaignId))
      .where(and(
        eq(projectCampaigns.projectId, projectId),
        eq(campaignTaskCompletions.verificationStatus, "verified"),
        gte(campaignTaskCompletions.completedAt, recentSince),
      )),
    db.select({ value: count() })
      .from(campaignClaimAttempts)
      .innerJoin(projectCampaigns, eq(projectCampaigns.id, campaignClaimAttempts.campaignId))
      .where(and(
        eq(projectCampaigns.projectId, projectId),
        eq(campaignClaimAttempts.status, "verified"),
        gte(campaignClaimAttempts.verifiedAt, recentSince),
      )),
    db.select({ value: count() }).from(projectLikes).where(and(
      eq(projectLikes.projectId, projectId),
      gte(projectLikes.createdAt, recentSince),
    )),
  ]);
  return {
    ...summary,
    taskRewardsAllocated: taskItems.length ? sumTokenAmounts(taskItems.map((row) => row.rewardAmount)) : null,
    referralRewardsAccrued: referralRewards.length ? sumTokenAmounts(referralRewards.map((row) => row.rewardAmount)) : "0",
    totalRewardsClaimed: verifiedClaims.length ? sumTokenAmounts(verifiedClaims.map((row) => row.rewardAmount)) : "0",
    remainingRewardBalance: balances.length
      ? sumTokenAmounts(balances.flatMap((row) => row.remainingTokenBalance ? [row.remainingTokenBalance] : []))
      : null,
    engagementLastSevenDays: Number(recentCompletions[0]?.value ?? 0)
      + Number(recentClaims[0]?.value ?? 0)
      + Number(recentLikes[0]?.value ?? 0),
  };
}

router.get("/discover/config", async (_req, res): Promise<void> => {
  const settings = await readDiscoverySettings();
  res.json(GetDiscoveryConfigResponse.parse({
    categories: settings.categories,
    sections: settings.sections,
    labels: settings.labels,
  }));
});

router.get("/discover/campaigns", async (req, res): Promise<void> => {
  // HTTP query values are strings; normalize singleton arrays and date-time filters before validation.
  const parsed = ListDiscoveryCampaignsQueryParams.safeParse(normalizeDiscoveryQueryParameters(req.query));
  if (!parsed.success) throw new HttpError(400, "INVALID_DISCOVERY_FILTERS", "One or more search filters are invalid. Review the filters and try again.");
  const settings = await readDiscoverySettings();
  const section = sectionForQuery(parsed.data, settings);
  if (parsed.data.section && !section?.enabled) {
    res.json(ListDiscoveryCampaignsResponse.parse({
      items: [],
      page: parsed.data.page,
      pageSize: Math.min(parsed.data.pageSize, section?.projectLimit ?? parsed.data.pageSize),
      total: 0,
    }));
    return;
  }
  const authUserId = getAuth(req).userId ?? undefined;
  const result = await queryDiscoveryRows(parsed.data, settings, { viewerId: authUserId });
  res.json(ListDiscoveryCampaignsResponse.parse({
    items: result.rows.flatMap((row) => {
      const item = makeCampaignItem(row, result.likedIds.has(row.project.id), settings);
      return item ? [item] : [];
    }),
    page: result.page,
    pageSize: result.pageSize,
    total: result.total,
  }));
});

router.get("/projects/:projectId", async (req, res): Promise<void> => {
  const params = GetPublicProjectDetailParams.safeParse(req.params);
  if (!params.success) throw new HttpError(404, "PROJECT_NOT_FOUND", "This project is not available.");
  const [project] = await db.select().from(projects).where(and(
    eq(projects.id, params.data.projectId),
    eq(projects.isEnabled, true),
    eq(projects.isPubliclyVisible, true),
    eq(projects.isLocked, false),
    isNotNull(projects.publishedSnapshot),
  )).limit(1);
  if (!project?.publishedSnapshot) throw new HttpError(404, "PROJECT_NOT_FOUND", "This project is not available.");

  const settings = await readDiscoverySettings();
  const paramsForRows = ListDiscoveryCampaignsQueryParams.parse({ page: 1, pageSize: 50 });
  const userId = getAuth(req).userId ?? undefined;
  const result = await queryDiscoveryRows(paramsForRows, settings, { projectId: project.id, viewerId: userId, all: true });
  const summary = publicProjectSummary(project, result.likedIds.has(project.id), result.rows[0]?.likes ?? 0, settings, true);
  if (!summary) throw new HttpError(404, "PROJECT_NOT_FOUND", "This project is not available.");

  const itemRows = result.rows.flatMap((row) => {
    const item = makeCampaignItem(row, result.likedIds.has(row.project.id), settings, true);
    return item ? [item] : [];
  });
  const metrics = await getProjectAnalytics(project.id);
  if (canRecordCommunityPageVisit(req)) {
    await db.transaction(async (tx) => { await recordCommunityPageVisit(tx, req, "project_viewed"); });
  }
  res.json(GetPublicProjectDetailResponse.parse({
    project: {
      ...summary,
      adminLabels: [...new Set([
        ...summary.adminLabels,
        ...(project.isFeatured && settings.labels.some((label) => label.key === "featured" && label.enabled && label.assignment === "automatic") ? ["featured"] : []),
        ...(project.isVerified && settings.labels.some((label) => label.key === "verified" && label.enabled && label.assignment === "automatic") ? ["verified"] : []),
      ])],
    },
    campaigns: itemRows,
    metrics,
  }));
});

router.post("/projects/:projectId/views", async (req, res): Promise<void> => {
  const params = RecordProjectViewParams.safeParse(req.params);
  if (!params.success) throw new HttpError(404, "PROJECT_NOT_FOUND", "This project is not available.");
  const account = await requireAccount(req);
  if (!account.emailVerifiedAt) throw new HttpError(403, "VERIFIED_EMAIL_REQUIRED", "Verify your email before recording a unique project view.");
  const [project] = await db.select({ id: projects.id }).from(projects).where(and(
    eq(projects.id, params.data.projectId),
    eq(projects.isEnabled, true),
    eq(projects.isPubliclyVisible, true),
    eq(projects.isLocked, false),
    isNotNull(projects.publishedSnapshot),
  )).limit(1);
  if (!project) throw new HttpError(404, "PROJECT_NOT_FOUND", "This project is not available.");
  const inserted = await db.insert(projectViews).values({
    projectId: project.id,
    userId: account.clerkUserId,
  }).onConflictDoNothing().returning({ id: projectViews.id });
  const [visitorCount] = await db.select({ value: count() }).from(projectViews).where(eq(projectViews.projectId, project.id));
  res.json(RecordProjectViewResponse.parse({
    projectId: project.id,
    recorded: inserted.length > 0,
    uniqueVisitors: Number(visitorCount?.value ?? 0),
  }));
});

router.put("/projects/:projectId/like", async (req, res): Promise<void> => {
  const params = SetProjectLikeParams.safeParse(req.params);
  const body = SetProjectLikeBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "PROJECT_NOT_FOUND", "This project is not available.");
  if (!body.success) throw new HttpError(400, "INVALID_LIKE_ACTION", "Choose whether to like or unlike this project.");
  const account = await requireAccount(req);
  if (!account.emailVerifiedAt) throw new HttpError(403, "VERIFIED_EMAIL_REQUIRED", "Verify your email before liking a project.");
  const [project] = await db.select({ id: projects.id }).from(projects).where(and(
    eq(projects.id, params.data.projectId),
    eq(projects.isEnabled, true),
    eq(projects.isPubliclyVisible, true),
    eq(projects.isLocked, false),
    isNotNull(projects.publishedSnapshot),
  )).limit(1);
  if (!project) throw new HttpError(404, "PROJECT_NOT_FOUND", "This project is not available.");
  if (body.data.liked) {
    await db.insert(projectLikes).values({
      projectId: project.id,
      userId: account.clerkUserId,
    }).onConflictDoNothing();
  } else {
    await db.delete(projectLikes).where(and(
      eq(projectLikes.projectId, project.id),
      eq(projectLikes.userId, account.clerkUserId),
    ));
  }
  const [likeCount] = await db.select({ value: count() }).from(projectLikes).where(eq(projectLikes.projectId, project.id));
  res.json(SetProjectLikeResponse.parse({
    projectId: project.id,
    liked: body.data.liked,
    likeCount: Number(likeCount?.value ?? 0),
  }));
});

router.get("/admin/discovery/settings", async (req, res): Promise<void> => {
  await requireAdmin(req);
  const settings = await readDiscoverySettings();
  const history = await db.select().from(discoveryRankingHistory)
    .orderBy(desc(discoveryRankingHistory.createdAt))
    .limit(10);
  res.json(GetAdminDiscoverySettingsResponse.parse({
    categories: settings.categories,
    sections: settings.sections,
    labels: settings.labels,
    additionalNetworks: settings.additionalNetworks,
    rankingMode: settings.rankingMode,
    campaignSortMode: settings.campaignSortMode,
    rankingWeights: settings.rankingWeights,
    rankingHistory: history.map((entry) => ({
      id: entry.id,
      mode: entry.mode,
      projectCount: entry.projectCount,
      createdAt: entry.createdAt,
    })),
  }));
});

router.put("/admin/discovery/settings", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const previousSettings = await readDiscoverySettings();
  const parsed = UpdateAdminDiscoverySettingsBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, "INVALID_DISCOVERY_SETTINGS", "Check categories, section order, labels, networks, and ranking weights.");
  const value = parsed.data;
  if (!isValidRankingWeights(value.rankingWeights)) {
    throw new HttpError(400, "INVALID_RANKING_WEIGHTS", "Ranking weights must be non-negative whole numbers that total 100.");
  }
  if (!isUniqueAdditionalNetworkList(value.additionalNetworks)) {
    throw new HttpError(409, "DUPLICATE_BLOCKCHAIN_NETWORK", "Additional network IDs and names must be unique and cannot duplicate a built-in network.");
  }
  const requiredAddressFormats = {
    evm: "evm_hex",
    hyperliquid: "evm_hex",
    solana: "solana_base58",
    tron: "tron_base58",
    bitcoin_utxo: "bitcoin_script",
    stellar: "stellar_strkey",
    near: "near_account",
  } as const;
  if (value.additionalNetworks.some((network) =>
    network.addressFormat !== "network_specific"
    && network.addressFormat !== requiredAddressFormats[network.family],
  )) {
    throw new HttpError(400, "INVALID_NETWORK_ADDRESS_FORMAT", "Select an address format that matches each network family.");
  }
  const expectedSections = new Set(DEFAULT_DISCOVERY_SECTIONS.map((section) => section.key));
  if (value.sections.length !== expectedSections.size
    || new Set(value.sections.map((section) => section.key)).size !== expectedSections.size
    || new Set(value.sections.map((section) => section.displayOrder)).size !== expectedSections.size
    || value.sections.some((section) => !expectedSections.has(section.key))) {
    throw new HttpError(400, "INVALID_DISCOVERY_SECTIONS", "Keep one settings entry for each supported discovery section.");
  }
  const expectedLabels = new Set(DEFAULT_DISCOVERY_LABELS.map((label) => label.key));
  if (value.labels.length !== expectedLabels.size
    || new Set(value.labels.map((label) => label.key)).size !== expectedLabels.size
    || value.labels.some((label) => !expectedLabels.has(label.key))) {
    throw new HttpError(400, "INVALID_DISCOVERY_LABELS", "Keep one settings entry for each supported discovery label.");
  }
  const categoryKeys = value.categories.map((category) => normalizeName(category));
  if (categoryKeys.some((category, index) => !category || categoryKeys.indexOf(category) !== index)) {
    throw new HttpError(409, "DUPLICATE_DISCOVERY_CATEGORY", "Category names must be unique.");
  }
  const additionalNetworks = value.additionalNetworks.map((network) => ({
    ...network,
    integrationStatus: "configuration_required" as const,
  }));
  const updatedAt = new Date();
  const rankingChanged = previousSettings.rankingMode !== value.rankingMode
    || JSON.stringify(previousSettings.rankingWeights) !== JSON.stringify(value.rankingWeights);
  await db.transaction(async (tx) => {
    await tx.insert(platformSettings).values({
      id: "primary",
      discoveryCategories: value.categories.map((category) => category.trim()),
      discoverySections: value.sections,
      discoveryLabels: value.labels,
      additionalNetworks,
      projectRankingMode: value.rankingMode,
      campaignSortMode: value.campaignSortMode,
      rankingWeights: value.rankingWeights,
      updatedBy: admin.clerkUserId,
      updatedAt,
    }).onConflictDoUpdate({
      target: platformSettings.id,
      set: {
        discoveryCategories: value.categories.map((category) => category.trim()),
        discoverySections: value.sections,
        discoveryLabels: value.labels,
        additionalNetworks,
        projectRankingMode: value.rankingMode,
        campaignSortMode: value.campaignSortMode,
        rankingWeights: value.rankingWeights,
        updatedBy: admin.clerkUserId,
        updatedAt,
      },
    });
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: "discovery_settings_updated",
      targetId: "primary",
    });
    if (rankingChanged) {
      const visibleProjects = await tx.select({
        projectId: projects.id,
        displayOrder: projects.displayOrder,
        isPinned: projects.isPinned,
      }).from(projects).where(and(
        isNotNull(projects.publishedSnapshot),
        eq(projects.isPubliclyVisible, true),
        eq(projects.isEnabled, true),
        eq(projects.isLocked, false),
      )).orderBy(asc(projects.displayOrder), asc(projects.createdAt));
      await tx.insert(discoveryRankingHistory).values({
        mode: value.rankingMode,
        projectCount: visibleProjects.length,
        orderSnapshot: visibleProjects,
        weightsSnapshot: value.rankingWeights,
        actorUserId: admin.clerkUserId,
      });
    }
  });
  const history = await db.select().from(discoveryRankingHistory)
    .orderBy(desc(discoveryRankingHistory.createdAt))
    .limit(10);
  res.json(UpdateAdminDiscoverySettingsResponse.parse({
    categories: value.categories.map((category) => category.trim()),
    sections: value.sections,
    labels: value.labels,
    additionalNetworks,
    rankingMode: value.rankingMode,
    campaignSortMode: value.campaignSortMode,
    rankingWeights: value.rankingWeights,
    rankingHistory: history.map((entry) => ({
      id: entry.id,
      mode: entry.mode,
      projectCount: entry.projectCount,
      createdAt: entry.createdAt,
    })),
  }));
});

async function projectAnalyticsRows() {
  const visibleProjects = await db.select().from(projects).where(and(
    isNotNull(projects.publishedSnapshot),
    eq(projects.isPubliclyVisible, true),
    eq(projects.isEnabled, true),
    eq(projects.isLocked, false),
  ));
  if (!visibleProjects.length) return [];
  const ids = visibleProjects.map((project) => project.id);
  const [participants, visitors, likes, completions, claims] = await Promise.all([
    db.select({
      projectId: projectCampaigns.projectId,
      value: sql<number>`COUNT(DISTINCT ${campaignTaskCompletions.userClerkId})`,
    }).from(projectCampaigns)
      .innerJoin(campaignTaskCompletions, eq(campaignTaskCompletions.campaignId, projectCampaigns.id))
      .where(and(inArray(projectCampaigns.projectId, ids), eq(campaignTaskCompletions.verificationStatus, "verified")))
      .groupBy(projectCampaigns.projectId),
    db.select({ projectId: projectViews.projectId, value: count() }).from(projectViews)
      .where(inArray(projectViews.projectId, ids)).groupBy(projectViews.projectId),
    db.select({ projectId: projectLikes.projectId, value: count() }).from(projectLikes)
      .where(inArray(projectLikes.projectId, ids)).groupBy(projectLikes.projectId),
    db.select({
      projectId: projectCampaigns.projectId,
      value: count(),
    }).from(projectCampaigns)
      .innerJoin(campaignTaskCompletions, eq(campaignTaskCompletions.campaignId, projectCampaigns.id))
      .where(and(inArray(projectCampaigns.projectId, ids), eq(campaignTaskCompletions.verificationStatus, "verified")))
      .groupBy(projectCampaigns.projectId),
    db.select({
      projectId: projectCampaigns.projectId,
      value: count(),
    }).from(projectCampaigns)
      .innerJoin(campaignClaimAttempts, eq(campaignClaimAttempts.campaignId, projectCampaigns.id))
      .where(and(
        inArray(projectCampaigns.projectId, ids),
        eq(campaignClaimAttempts.status, "verified"),
      ))
      .groupBy(projectCampaigns.projectId),
  ]);
  const lookup = (items: Array<{ projectId: string | null; value: number }>) =>
    new Map(items.filter((item): item is { projectId: string; value: number } => !!item.projectId)
      .map((item) => [item.projectId, countValue(item.value)]));
  const participantsByProject = lookup(participants);
  const visitorsByProject = lookup(visitors);
  const likesByProject = lookup(likes);
  const completionsByProject = lookup(completions);
  const claimsByProject = lookup(claims);
  return visibleProjects.map((project) => ({
    project,
    projectId: project.id,
    projectName: project.publishedSnapshot?.name ?? project.name,
    category: project.publishedSnapshot?.category ?? null,
    participants: participantsByProject.get(project.id) ?? 0,
    uniqueVisitors: visitorsByProject.get(project.id) ?? 0,
    likes: likesByProject.get(project.id) ?? 0,
    taskCompletions: completionsByProject.get(project.id) ?? 0,
    successfulClaims: claimsByProject.get(project.id) ?? 0,
    verified: project.isVerified,
  }));
}

router.get("/admin/discovery/analytics", async (req, res): Promise<void> => {
  await requireAdmin(req);
  const publishedProjects = await db.select().from(projects).where(and(
    isNotNull(projects.publishedSnapshot),
    eq(projects.isPubliclyVisible, true),
    eq(projects.isEnabled, true),
    eq(projects.isLocked, false),
    eq(projects.isLocked, false),
  ));
  const pendingProjects = await db.select({ value: count() }).from(projects).where(eq(projects.status, "review_pending"));
  const pendingCampaigns = await db.select({ value: count() }).from(projectCampaigns).where(eq(projectCampaigns.status, "review_pending"));
  const claims = await db.select({ value: count() }).from(campaignClaimAttempts).where(eq(campaignClaimAttempts.status, "verified"));
  const campaignRows = publishedProjects.length
    ? await db.select({
      project: projects,
      campaign: projectCampaigns,
      funding: campaignFundingMonitor,
    }).from(projectCampaigns)
      .innerJoin(projects, eq(projects.id, projectCampaigns.projectId))
      .leftJoin(campaignFundingMonitor, eq(campaignFundingMonitor.campaignId, projectCampaigns.id))
      .where(and(
        inArray(projects.id, publishedProjects.map((project) => project.id)),
        eq(projects.isEnabled, true),
        eq(projects.isPubliclyVisible, true),
        eq(projectCampaigns.isOfficial, false),
        isNotNull(projectCampaigns.publishedSnapshot),
      ))
    : [];
  const statusCounts = { upcoming: 0, running: 0, inactive: 0, complete: 0, testnet: 0, mainnet: 0 };
  for (const row of campaignRows) {
    const snapshot = row.campaign.publishedSnapshot as Record<string, unknown> | null;
    if (!snapshot) continue;
    const status = getDiscoveryStatus({
      startsAt: new Date(String(snapshot.startsAt)),
      endsAt: new Date(String(snapshot.endsAt)),
      enabled: row.campaign.isEnabled,
      statusOverride: row.campaign.statusOverride as "inactive" | "complete" | null,
      fundingCompletedAt: row.funding?.completedAt,
    });
    statusCounts[status] += 1;
    if (snapshot.airdropType === "testnet") statusCounts.testnet += 1;
    if (snapshot.airdropType === "mainnet") statusCounts.mainnet += 1;
  }
  const rows = await projectAnalyticsRows();
  const rank = (field: "participants" | "likes" | "taskCompletions" | "successfulClaims") => {
    return [...rows].sort((a, b) => b[field] - a[field] || a.projectName.localeCompare(b.projectName)).slice(0, 10);
  };
  const mostPopular = [...rows].sort((a, b) =>
    (b.participants + b.uniqueVisitors + b.likes + b.taskCompletions)
      - (a.participants + a.uniqueVisitors + a.likes + a.taskCompletions)
    || a.projectName.localeCompare(b.projectName),
  ).slice(0, 10);
  const analyticsProject = (row: typeof rows[number]) => ({
    projectId: row.projectId,
    projectName: row.projectName,
    category: row.category,
    participants: row.participants,
    uniqueVisitors: row.uniqueVisitors,
    likes: row.likes,
    taskCompletions: row.taskCompletions,
    successfulClaims: row.successfulClaims,
  });
  res.json(GetAdminDiscoveryAnalyticsResponse.parse({
    listedProjects: publishedProjects.length,
    pendingApprovals: Number(pendingProjects[0]?.value ?? 0) + Number(pendingCampaigns[0]?.value ?? 0),
    upcomingAirdrops: statusCounts.upcoming,
    runningAirdrops: statusCounts.running,
    inactiveAirdrops: statusCounts.inactive,
    completeAirdrops: statusCounts.complete,
    testnetAirdrops: statusCounts.testnet,
    mainnetAirdrops: statusCounts.mainnet,
    featuredProjects: publishedProjects.filter((project) => project.isFeatured).length,
    claimActivity: Number(claims[0]?.value ?? 0),
    mostPopular: mostPopular.map(analyticsProject),
    mostLiked: rank("likes").map(analyticsProject),
    highestParticipation: rank("participants").map(analyticsProject),
    generatedAt: new Date(),
  }));
});

router.get("/admin/discovery/order", async (req, res): Promise<void> => {
  await requireAdmin(req);
  const settings = await readDiscoverySettings();
  const rows = await projectAnalyticsRows();
  const ids = rows.map((row) => row.projectId);
  const orderedProjects = ids.length
    ? await db.select({
      id: projects.id,
      displayOrder: projects.displayOrder,
      isPinned: projects.isPinned,
    }).from(projects).where(inArray(projects.id, ids))
      .orderBy(asc(projects.displayOrder), asc(projects.createdAt))
    : [];
  const byId = new Map(rows.map((row) => [row.projectId, row]));
  res.json(GetAdminDiscoveryOrderResponse.parse({
    mode: settings.rankingMode,
    items: orderedProjects.flatMap((item) => {
      const data = byId.get(item.id);
      return data ? [{
        projectId: data.projectId,
        projectName: data.projectName,
        category: data.category,
        isPinned: item.isPinned,
        displayOrder: item.displayOrder,
        participants: data.participants,
        uniqueVisitors: data.uniqueVisitors,
        likes: data.likes,
        taskCompletions: data.taskCompletions,
        verified: data.verified,
      }] : [];
    }),
  }));
});

router.put("/admin/discovery/order", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const parsed = UpdateAdminDiscoveryOrderBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, "INVALID_DISCOVERY_ORDER", "Choose a ranking mode and arrange all published projects.");
  const projectsNow = await db.select({ id: projects.id }).from(projects).where(and(
    isNotNull(projects.publishedSnapshot),
    eq(projects.isPubliclyVisible, true),
    eq(projects.isEnabled, true),
    eq(projects.isLocked, false),
  ));
  const actualIds = new Set(projectsNow.map((project) => project.id));
  const inputIds = new Set(parsed.data.orderedProjectIds);
  if (actualIds.size !== inputIds.size || [...actualIds].some((id) => !inputIds.has(id))) {
    throw new HttpError(409, "DISCOVERY_ORDER_STALE", "The project list changed. Refresh it before saving a new order.");
  }
  if (parsed.data.pinnedProjectIds.some((id) => !inputIds.has(id))) {
    throw new HttpError(400, "INVALID_PINNED_PROJECT", "Only projects in the current order can be pinned.");
  }
  const settings = await readDiscoverySettings();
  const orderSnapshot = parsed.data.orderedProjectIds.map((projectId, displayOrder) => ({
    projectId,
    isPinned: parsed.data.pinnedProjectIds.includes(projectId),
    displayOrder,
  }));
  await db.transaction(async (tx) => {
    for (const item of orderSnapshot) {
      await tx.update(projects).set({
        displayOrder: item.displayOrder,
        isPinned: item.isPinned,
        updatedAt: new Date(),
      }).where(eq(projects.id, item.projectId));
    }
    await tx.insert(platformSettings).values({
      id: "primary",
      projectRankingMode: parsed.data.mode,
      updatedBy: admin.clerkUserId,
    }).onConflictDoUpdate({
      target: platformSettings.id,
      set: { projectRankingMode: parsed.data.mode, updatedBy: admin.clerkUserId, updatedAt: new Date() },
    });
    await tx.insert(discoveryRankingHistory).values({
      mode: parsed.data.mode,
      projectCount: orderSnapshot.length,
      orderSnapshot,
      weightsSnapshot: settings.rankingWeights,
      actorUserId: admin.clerkUserId,
    });
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: "discovery_order_updated",
      targetId: "primary",
    });
  });
  const history = await db.select().from(discoveryRankingHistory)
    .orderBy(desc(discoveryRankingHistory.createdAt))
    .limit(10);
  const updatedSettings = await readDiscoverySettings();
  const resultRows = await projectAnalyticsRows();
  const resultById = new Map(resultRows.map((row) => [row.projectId, row]));
  res.json(UpdateAdminDiscoveryOrderResponse.parse({
    mode: updatedSettings.rankingMode,
    items: orderSnapshot.flatMap((item) => {
      const data = resultById.get(item.projectId);
      return data ? [{
        projectId: item.projectId,
        projectName: data.projectName,
        category: data.category,
        isPinned: item.isPinned,
        displayOrder: item.displayOrder,
        participants: data.participants,
        uniqueVisitors: data.uniqueVisitors,
        likes: data.likes,
        taskCompletions: data.taskCompletions,
        verified: data.verified,
      }] : [];
    }),
    rankingHistory: history.map((entry) => ({
      id: entry.id,
      mode: entry.mode,
      projectCount: entry.projectCount,
      createdAt: entry.createdAt,
    })),
  }));
});

router.patch("/admin/project-desk/projects/:projectId/discovery-settings", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const params = UpdateAdminProjectDiscoverySettingsParams.safeParse(req.params);
  const parsed = UpdateAdminProjectDiscoverySettingsBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  if (!parsed.success) throw new HttpError(400, "INVALID_PROJECT_DISCOVERY_SETTINGS", "Review the project visibility and label settings.");
  const [project] = await db.select().from(projects).where(eq(projects.id, params.data.projectId)).limit(1);
  if (!project) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  if (!project.publishedSnapshot && parsed.data.isPubliclyVisible) {
    throw new HttpError(409, "PROJECT_NOT_APPROVED", "A project needs an approved published version before it can be made public.");
  }
  const settings = await readDiscoverySettings();
  const validKeys = new Set(settings.labels
    .filter((label) => label.enabled && label.assignment === "manual")
    .map((label) => label.key));
  if (parsed.data.adminLabels.some((label) => !validKeys.has(label))) {
    throw new HttpError(400, "INVALID_ADMIN_LABEL", "Choose labels currently configured by Admin.");
  }
  const updated = await db.transaction(async (tx) => {
    const [saved] = await tx.update(projects).set({
      ...parsed.data,
      updatedAt: new Date(),
    }).where(and(
      eq(projects.id, project.id),
      eq(projects.updatedAt, project.updatedAt),
    )).returning();
    if (!saved) return null;
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: "project_discovery_controls_updated",
      targetId: project.id,
    });
    return saved;
  });
  if (!updated) throw new HttpError(409, "PROJECT_DISCOVERY_UPDATE_CONFLICT", "The project changed while Admin was editing its discovery settings. Refresh and try again.");
  res.json(UpdateAdminProjectDiscoverySettingsResponse.parse({
    projectId: updated.id,
    isPubliclyVisible: updated.isPubliclyVisible,
    isFeatured: updated.isFeatured,
    isVerified: updated.isVerified,
    adminLabels: updated.adminLabels,
  }));
});

router.patch("/admin/project-desk/campaigns/:campaignId/discovery-settings", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const params = UpdateAdminCampaignDiscoverySettingsParams.safeParse(req.params);
  const parsed = UpdateAdminCampaignDiscoverySettingsBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "Campaign not found.");
  if (!parsed.success) throw new HttpError(400, "INVALID_CAMPAIGN_DISCOVERY_SETTINGS", "Review the campaign type, status, labels, and order.");
  const [campaign] = await db.select().from(projectCampaigns).where(eq(projectCampaigns.id, params.data.campaignId)).limit(1);
  if (!campaign?.projectId || campaign.isOfficial || !campaign.publishedSnapshot) {
    throw new HttpError(404, "CAMPAIGN_NOT_FOUND", "Only a published project-owner campaign can be updated here.");
  }
  const settings = await readDiscoverySettings();
  const validKeys = new Set(settings.labels
    .filter((label) => label.enabled && label.assignment === "manual")
    .map((label) => label.key));
  if (parsed.data.adminLabels.some((label) => !validKeys.has(label))) {
    throw new HttpError(400, "INVALID_ADMIN_LABEL", "Choose labels currently configured by Admin.");
  }
  const snapshot = campaign.publishedSnapshot as Record<string, unknown>;
  const updatedSnapshot = { ...snapshot, airdropType: parsed.data.airdropType };
  const updated = await db.transaction(async (tx) => {
    const ordered = await tx.select({ id: projectCampaigns.id }).from(projectCampaigns)
      .where(and(
        eq(projectCampaigns.isOfficial, false),
        isNotNull(projectCampaigns.publishedSnapshot),
      ))
      .orderBy(asc(projectCampaigns.displayOrder), asc(projectCampaigns.createdAt));
    const withoutTarget = ordered.map((item) => item.id).filter((id) => id !== campaign.id);
    const insertionIndex = Math.max(0, Math.min(parsed.data.displayOrder, withoutTarget.length));
    const orderedIds = [
      ...withoutTarget.slice(0, insertionIndex),
      campaign.id,
      ...withoutTarget.slice(insertionIndex),
    ];
    for (const [displayOrder, campaignId] of orderedIds.entries()) {
      if (campaignId === campaign.id) continue;
      await tx.update(projectCampaigns).set({ displayOrder, updatedAt: new Date() })
        .where(eq(projectCampaigns.id, campaignId));
    }
    const [saved] = await tx.update(projectCampaigns).set({
      airdropType: parsed.data.airdropType,
      statusOverride: parsed.data.statusOverride,
      isEnabled: parsed.data.isEnabled,
      isPinned: parsed.data.isPinned,
      displayOrder: insertionIndex,
      adminLabels: parsed.data.adminLabels,
      publishedSnapshot: updatedSnapshot,
      updatedAt: new Date(),
    }).where(and(
      eq(projectCampaigns.id, campaign.id),
      eq(projectCampaigns.updatedAt, campaign.updatedAt),
    )).returning();
    if (!saved) return null;
    await tx.insert(platformSettings).values({
      id: "primary",
      campaignSortMode: "manual",
      updatedBy: admin.clerkUserId,
    }).onConflictDoUpdate({
      target: platformSettings.id,
      set: { campaignSortMode: "manual", updatedBy: admin.clerkUserId, updatedAt: new Date() },
    });
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: "campaign_discovery_controls_updated",
      targetId: campaign.id,
    });
    return saved;
  });
  if (!updated) throw new HttpError(409, "CAMPAIGN_DISCOVERY_UPDATE_CONFLICT", "The campaign changed while Admin was editing it. Refresh and try again.");
  res.json(UpdateAdminCampaignDiscoverySettingsResponse.parse({
    campaignId: updated.id,
    airdropType: updated.airdropType,
    statusOverride: updated.statusOverride,
    isEnabled: updated.isEnabled,
    isPinned: updated.isPinned,
    displayOrder: updated.displayOrder,
    adminLabels: updated.adminLabels,
  }));
});

router.get("/project-desk/projects/:projectId/analytics", async (req, res, next): Promise<void> => {
  try {
    const params = GetMyProjectAnalyticsParams.safeParse(req.params);
    if (!params.success) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
    const account = await requireAccount(req);
    const [project] = await db.select().from(projects).where(eq(projects.id, params.data.projectId)).limit(1);
    if (!project) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
    if (account.clerkUserId !== project.ownerUserId && account.role !== "super_admin") {
      throw new HttpError(403, "PROJECT_ANALYTICS_ACCESS_REQUIRED", "Only the project owner or Super Admin can view these analytics.");
    }
    res.json(GetMyProjectAnalyticsResponse.parse(await getProjectAnalytics(project.id)));
  } catch (error) {
    next(error);
  }
});

export default router;
