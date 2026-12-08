import { Router, type IRouter } from "express";
import { and, count, desc, eq, ilike, isNotNull, or, sql } from "drizzle-orm";
import {
  GetAdminCampaignOrderResponse,
  GetAdminCampaignReportResponse,
  GetAdminOverviewResponse,
  ListAdminUsersQueryParams,
  ListAdminUsersResponse,
  UpdateAdminCampaignOrderBody,
  UpdateAdminCampaignOrderResponse,
  UpdateAdminUserRoleBody,
  UpdateAdminUserRoleParams,
  UpdateAdminUserRoleResponse,
  UpdateAdminUserStatusBody,
  UpdateAdminUserStatusParams,
  UpdateAdminUserStatusResponse,
} from "@workspace/api-zod";
import {
  adminActivity,
  appUsers,
  campaignClaimAttempts,
  campaignFundingMonitor,
  campaignReferralRewards,
  campaignTaskCompletions,
  db,
  inAppNotifications,
  platformSettings,
  projectCampaigns,
  projectOwnerRequests,
  projects,
  supportThreads,
} from "@workspace/db";
import { requireAdmin, requireSuperAdmin } from "../lib/authz";
import { prioritizeCampaigns, type CampaignSortMode } from "../lib/campaign-priority";
import { publishedCampaignTasks, sumTokenAmounts } from "../lib/campaign-tasks";
import { HttpError } from "../middlewares/errors";

const router: IRouter = Router();

function dateFromSnapshot(value: unknown, fallback: Date): Date {
  if (typeof value !== "string") return fallback;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time) : fallback;
}

function lifecycleStatus(
  start: Date,
  end: Date,
  enabled: boolean,
  completedAt: Date | null,
  locked = false,
): "active" | "upcoming" | "completed" | "paused" {
  if (completedAt || Date.now() >= end.getTime()) return "completed";
  if (!enabled || locked) return "paused";
  return Date.now() < start.getTime() ? "upcoming" : "active";
}

function userView(user: typeof appUsers.$inferSelect, adminUserId: string, canManageRoles: boolean) {
  return {
    clerkUserId: user.clerkUserId,
    email: user.email,
    emailVerified: !!user.emailVerifiedAt,
    countryName: user.countryName,
    role: user.role as "user" | "project_owner" | "admin" | "super_admin",
    status: user.status as "active" | "suspended",
    marketingSubscribed: user.marketingSubscribed,
    createdAt: user.createdAt.toISOString(),
    canManageRole: canManageRoles && user.role !== "super_admin" && user.clerkUserId !== adminUserId,
  };
}

async function adminCampaignOrder() {
  const [settings] = await db.select().from(platformSettings).limit(1);
  const rows = await db.select({
    campaign: projectCampaigns,
    projectName: projects.name,
    projectSnapshot: projects.publishedSnapshot,
    fundingCompletedAt: campaignFundingMonitor.completedAt,
  })
    .from(projectCampaigns)
    .innerJoin(projects, eq(projectCampaigns.projectId, projects.id))
    .leftJoin(campaignFundingMonitor, eq(campaignFundingMonitor.campaignId, projectCampaigns.id))
    .where(isNotNull(projectCampaigns.publishedSnapshot));
  const mode = (settings?.campaignSortMode ?? "automatic") as CampaignSortMode;
  const prioritized = prioritizeCampaigns(rows.map((row) => row.campaign), mode);
  const rowById = new Map(rows.map((row) => [row.campaign.id, row]));
  return GetAdminCampaignOrderResponse.parse({
    mode,
    items: prioritized.map(({ campaign, displayOrder, rewardPriority }) => {
      const row = rowById.get(campaign.id)!;
      const snapshot = campaign.publishedSnapshot as Record<string, unknown> | null;
      const projectSnapshot = row.projectSnapshot as Record<string, unknown> | null;
      const startsAt = dateFromSnapshot(snapshot?.startsAt, campaign.startsAt);
      const endsAt = dateFromSnapshot(snapshot?.endsAt, campaign.endsAt);
      return {
        campaignId: campaign.id,
        projectName: typeof projectSnapshot?.name === "string" ? projectSnapshot.name : row.projectName,
        campaignName: typeof snapshot?.name === "string" ? snapshot.name : campaign.name,
        network: typeof snapshot?.network === "string" ? snapshot.network : campaign.network,
        tokenSymbol: typeof snapshot?.tokenSymbol === "string" ? snapshot.tokenSymbol : campaign.tokenSymbol,
        status: lifecycleStatus(startsAt, endsAt, campaign.isEnabled, row.fundingCompletedAt, campaign.isLocked),
        displayOrder,
        listedAt: (campaign.submittedAt ?? campaign.createdAt).toISOString(),
        rewardPriority,
      };
    }),
  });
}

router.get("/admin/overview", async (req, res): Promise<void> => {
  await requireAdmin(req);
  const [
    registeredUsers,
    activeUsers,
    suspendedUsers,
    projectOwners,
    pendingOwnerRequests,
    projectsPendingReview,
    approvedProjects,
    campaignsPendingReview,
    claimAttempts,
    verifiedClaims,
    referralRewardsAccrued,
    openSupportConversations,
    campaignRows,
    fundingRows,
  ] = await Promise.all([
    db.select({ total: count() }).from(appUsers),
    db.select({ total: count() }).from(appUsers).where(eq(appUsers.status, "active")),
    db.select({ total: count() }).from(appUsers).where(eq(appUsers.status, "suspended")),
    db.select({ total: count() }).from(appUsers).where(eq(appUsers.role, "project_owner")),
    db.select({ total: count() }).from(projectOwnerRequests).where(eq(projectOwnerRequests.status, "pending")),
    db.select({ total: count() }).from(projects).where(eq(projects.status, "review_pending")),
    db.select({ total: count() }).from(projects).where(and(eq(projects.status, "approved"), isNotNull(projects.publishedSnapshot))),
    db.select({ total: count() }).from(projectCampaigns).where(eq(projectCampaigns.status, "review_pending")),
    db.select({ total: count() }).from(campaignClaimAttempts),
    db.select({ total: count() }).from(campaignClaimAttempts).where(eq(campaignClaimAttempts.status, "verified")),
    db.select({ total: count() }).from(campaignReferralRewards)
      .innerJoin(campaignTaskCompletions, eq(campaignTaskCompletions.id, campaignReferralRewards.sourceCompletionId))
      .where(and(
        eq(campaignReferralRewards.status, "accrued"),
        eq(campaignTaskCompletions.verificationStatus, "verified"),
      )),
    db.select({ total: count() }).from(supportThreads).where(eq(supportThreads.status, "open")),
    db.select().from(projectCampaigns).where(eq(projectCampaigns.status, "approved")),
    db.select({ campaignId: campaignFundingMonitor.campaignId, completedAt: campaignFundingMonitor.completedAt }).from(campaignFundingMonitor),
  ]);
  const completedByCampaign = new Map(fundingRows.map((row) => [row.campaignId, row.completedAt]));
  let activeCampaigns = 0;
  let upcomingCampaigns = 0;
  let completedCampaigns = 0;
  for (const campaign of campaignRows) {
    const snapshot = campaign.publishedSnapshot as Record<string, unknown> | null;
    const start = dateFromSnapshot(snapshot?.startsAt, campaign.startsAt);
    const end = dateFromSnapshot(snapshot?.endsAt, campaign.endsAt);
    const status = lifecycleStatus(start, end, campaign.isEnabled, completedByCampaign.get(campaign.id) ?? null, campaign.isLocked);
    if (status === "active") activeCampaigns += 1;
    else if (status === "upcoming") upcomingCampaigns += 1;
    else if (status === "completed") completedCampaigns += 1;
  }
  res.json(GetAdminOverviewResponse.parse({
    registeredUsers: Number(registeredUsers[0]?.total ?? 0),
    activeUsers: Number(activeUsers[0]?.total ?? 0),
    suspendedUsers: Number(suspendedUsers[0]?.total ?? 0),
    projectOwners: Number(projectOwners[0]?.total ?? 0),
    pendingOwnerRequests: Number(pendingOwnerRequests[0]?.total ?? 0),
    projectsPendingReview: Number(projectsPendingReview[0]?.total ?? 0),
    approvedProjects: Number(approvedProjects[0]?.total ?? 0),
    campaignsPendingReview: Number(campaignsPendingReview[0]?.total ?? 0),
    activeCampaigns,
    upcomingCampaigns,
    completedCampaigns,
    claimAttempts: Number(claimAttempts[0]?.total ?? 0),
    verifiedClaims: Number(verifiedClaims[0]?.total ?? 0),
    referralRewardsAccrued: Number(referralRewardsAccrued[0]?.total ?? 0),
    openSupportConversations: Number(openSupportConversations[0]?.total ?? 0),
    generatedAt: new Date().toISOString(),
  }));
});

router.get("/admin/reports/campaigns", async (req, res): Promise<void> => {
  await requireAdmin(req);
  const [campaignRows, completionRows, claimRows, referralRows, fundingRows] = await Promise.all([
    db.select({ campaign: projectCampaigns, projectName: projects.name, projectSnapshot: projects.publishedSnapshot })
      .from(projectCampaigns)
      .leftJoin(projects, eq(projectCampaigns.projectId, projects.id))
      .orderBy(desc(projectCampaigns.updatedAt)),
    db.select({
      campaignId: campaignTaskCompletions.campaignId,
      participants: sql<number>`count(distinct ${campaignTaskCompletions.userClerkId})`,
      taskCompletions: count(),
    }).from(campaignTaskCompletions)
      .where(eq(campaignTaskCompletions.verificationStatus, "verified"))
      .groupBy(campaignTaskCompletions.campaignId),
    db.select({
      campaignId: campaignClaimAttempts.campaignId,
      claimAttempts: count(),
      verifiedClaims: sql<number>`count(*) filter (where ${campaignClaimAttempts.status} = 'verified')`,
    }).from(campaignClaimAttempts).groupBy(campaignClaimAttempts.campaignId),
    db.select({
      campaignId: campaignReferralRewards.campaignId,
      status: campaignReferralRewards.status,
      rewardAmount: campaignReferralRewards.rewardAmount,
    }).from(campaignReferralRewards)
      .innerJoin(campaignTaskCompletions, eq(campaignTaskCompletions.id, campaignReferralRewards.sourceCompletionId))
      .where(eq(campaignTaskCompletions.verificationStatus, "verified")),
    db.select().from(campaignFundingMonitor),
  ]);
  const completionsById = new Map(completionRows.map((row) => [row.campaignId, row]));
  const claimsById = new Map(claimRows.map((row) => [row.campaignId, row]));
  const fundingById = new Map(fundingRows.map((row) => [row.campaignId, row]));
  const referralById = new Map<string, { accrued: string[]; undistributed: string[] }>();
  for (const reward of referralRows) {
    const current = referralById.get(reward.campaignId) ?? { accrued: [], undistributed: [] };
    if (reward.status === "accrued") current.accrued.push(reward.rewardAmount);
    else current.undistributed.push(reward.rewardAmount);
    referralById.set(reward.campaignId, current);
  }
  const now = Date.now();
  const items = campaignRows.map(({ campaign, projectName, projectSnapshot }) => {
    const snapshot = campaign.publishedSnapshot as Record<string, unknown> | null;
    const projectPublic = projectSnapshot as Record<string, unknown> | null;
    const tasks = snapshot
      ? publishedCampaignTasks(snapshot)
      : campaign.tasks;
    const referralAmount = typeof snapshot?.referralRewardAmount === "string"
      ? snapshot.referralRewardAmount
      : campaign.referralRewardAmount;
    const funding = fundingById.get(campaign.id);
    const completion = completionsById.get(campaign.id);
    const claims = claimsById.get(campaign.id);
    const referrals = referralById.get(campaign.id) ?? { accrued: [], undistributed: [] };
    const startsAt = dateFromSnapshot(snapshot?.startsAt, campaign.startsAt).getTime();
    const endsAt = dateFromSnapshot(snapshot?.endsAt, campaign.endsAt).getTime();
    const campaignStatus = lifecycleStatus(
      new Date(startsAt),
      new Date(endsAt),
      campaign.isEnabled,
      funding?.completedAt ?? null,
      campaign.isLocked,
    );
    return {
      campaignId: campaign.id,
      projectName: campaign.isOfficial ? "Airdrop Launchpad" : typeof projectPublic?.name === "string" ? projectPublic.name : projectName ?? "Project unavailable",
      campaignName: typeof snapshot?.name === "string" ? snapshot.name : campaign.name,
      approvalStatus: campaign.status as "draft" | "review_pending" | "approved" | "rejected",
      campaignStatus,
      network: typeof snapshot?.network === "string" ? snapshot.network : campaign.network,
      tokenSymbol: typeof snapshot?.tokenSymbol === "string" ? snapshot.tokenSymbol : campaign.tokenSymbol,
      participants: Number(completion?.participants ?? 0),
      taskCompletions: Number(completion?.taskCompletions ?? 0),
      claimAttempts: Number(claims?.claimAttempts ?? 0),
      verifiedClaims: Number(claims?.verifiedClaims ?? 0),
      taskRewardsAllocated: sumTokenAmounts(tasks.map((task) => task.rewardAmount)),
      referralRewardsAccrued: sumTokenAmounts(referrals.accrued),
      referralRewardsUndistributed: sumTokenAmounts(referrals.undistributed),
      totalDepositedTokens: funding?.totalDepositedTokens ?? null,
      totalAllocatedTokens: funding?.totalAllocatedTokens ?? null,
      totalDistributedTokens: funding?.totalDistributedTokens ?? null,
      reservedTokens: funding?.reservedTokenBalance ?? null,
      remainingTokens: funding?.remainingTokenBalance ?? null,
      balanceStatus: funding?.balanceStatus ?? "not_configured",
      gasFundingStatus: funding?.gasFundingStatus ?? (campaign.gasPayer === "project_owner" ? "unknown" : "not_applicable"),
      lastCheckedAt: funding?.lastCheckedAt?.toISOString() ?? null,
    };
  });
  res.json(GetAdminCampaignReportResponse.parse({ items, generatedAt: new Date(now).toISOString() }));
});

router.get("/admin/users", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const parsed = ListAdminUsersQueryParams.safeParse(req.query);
  if (!parsed.success) throw new HttpError(400, "INVALID_USER_QUERY", "The user search filters are invalid.");
  const filters = [];
  if (parsed.data.role) filters.push(eq(appUsers.role, parsed.data.role));
  if (parsed.data.status) filters.push(eq(appUsers.status, parsed.data.status));
  if (parsed.data.search?.trim()) {
    const escaped = parsed.data.search.trim().replace(/[\\%_]/g, (character) => `\\${character}`);
    filters.push(or(ilike(appUsers.email, `%${escaped}%`), ilike(appUsers.clerkUserId, `%${escaped}%`))!);
  }
  const where = filters.length ? and(...filters) : undefined;
  const [totalRow] = await db.select({ total: count() }).from(appUsers).where(where);
  const rows = await db.select().from(appUsers).where(where)
    .orderBy(desc(appUsers.createdAt))
    .limit(parsed.data.pageSize)
    .offset((parsed.data.page - 1) * parsed.data.pageSize);
  res.json(ListAdminUsersResponse.parse({
    items: rows.map((user) => userView(user, admin.clerkUserId, admin.role === "super_admin")),
    page: parsed.data.page,
    pageSize: parsed.data.pageSize,
    total: Number(totalRow?.total ?? 0),
  }));
});

router.patch("/admin/users/:userId/status", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const params = UpdateAdminUserStatusParams.safeParse(req.params);
  const parsed = UpdateAdminUserStatusBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "USER_NOT_FOUND", "Account not found.");
  if (!parsed.success) throw new HttpError(400, "INVALID_USER_STATUS", "Choose active or suspended.");
  const updated = await db.transaction(async (tx) => {
    const [target] = await tx.select().from(appUsers).where(eq(appUsers.clerkUserId, params.data.userId)).for("update").limit(1);
    if (!target) return null;
    if (target.clerkUserId === admin.clerkUserId) {
      throw new HttpError(409, "CANNOT_CHANGE_OWN_STATUS", "You cannot suspend or deactivate your own account.");
    }
    if ((target.role === "admin" || target.role === "super_admin") && admin.role !== "super_admin") {
      throw new HttpError(403, "PROTECTED_ADMIN_ACCOUNT", "Only Super Admin can change another administrator's status.");
    }
    if (target.role === "super_admin" && parsed.data.status === "suspended") {
      const activeSuperAdmins = await tx.select({ id: appUsers.clerkUserId }).from(appUsers)
        .where(and(eq(appUsers.role, "super_admin"), eq(appUsers.status, "active")))
        .for("update");
      if (activeSuperAdmins.length <= 1) {
        throw new HttpError(409, "LAST_SUPER_ADMIN", "The last active Super Admin cannot be suspended.");
      }
    }
    const [saved] = await tx.update(appUsers)
      .set({ status: parsed.data.status, updatedAt: new Date() })
      .where(eq(appUsers.clerkUserId, target.clerkUserId))
      .returning();
    if (target.status !== saved.status) {
      await tx.insert(adminActivity).values({
        actorUserId: admin.clerkUserId,
        action: saved.status === "suspended" ? "user_account_suspended" : "user_account_reactivated",
        targetId: saved.clerkUserId,
      });
      await tx.insert(inAppNotifications).values({
        clerkUserId: saved.clerkUserId,
        subject: saved.status === "suspended" ? "Account access paused" : "Account access restored",
        body: saved.status === "suspended"
          ? "An administrator suspended access to your Airdrop Launchpad account."
          : "An administrator restored access to your Airdrop Launchpad account.",
        kind: "service",
      });
    }
    return saved;
  });
  if (!updated) throw new HttpError(404, "USER_NOT_FOUND", "Account not found.");
  res.json(UpdateAdminUserStatusResponse.parse(userView(updated, admin.clerkUserId, admin.role === "super_admin")));
});

router.patch("/admin/users/:userId/role", async (req, res): Promise<void> => {
  const admin = await requireSuperAdmin(req);
  const params = UpdateAdminUserRoleParams.safeParse(req.params);
  const parsed = UpdateAdminUserRoleBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "USER_NOT_FOUND", "Account not found.");
  if (!parsed.success) throw new HttpError(400, "INVALID_USER_ROLE", "Choose a supported account role.");
  const updated = await db.transaction(async (tx) => {
    const [target] = await tx.select().from(appUsers).where(eq(appUsers.clerkUserId, params.data.userId)).for("update").limit(1);
    if (!target) return null;
    if (target.clerkUserId === admin.clerkUserId || target.role === "super_admin") {
      throw new HttpError(409, "PROTECTED_ADMIN_ACCOUNT", "Super Admin roles cannot be changed through user management.");
    }
    if (parsed.data.role === "admin" && (target.status !== "active" || !target.email || !target.emailVerifiedAt)) {
      throw new HttpError(409, "ADMIN_ACCOUNT_NOT_READY", "Only active, email-verified accounts can become administrators.");
    }
    if (parsed.data.role === "project_owner" && target.role !== "project_owner") {
      const [approvedRequest] = await tx.select({ id: projectOwnerRequests.id }).from(projectOwnerRequests)
        .where(and(eq(projectOwnerRequests.applicantUserId, target.clerkUserId), eq(projectOwnerRequests.status, "approved")))
        .limit(1);
      if (!approvedRequest) throw new HttpError(409, "OWNER_APPROVAL_REQUIRED", "Project-owner access must be approved through the Project Desk review queue.");
    }
    const [saved] = await tx.update(appUsers)
      .set({ role: parsed.data.role, updatedAt: new Date() })
      .where(eq(appUsers.clerkUserId, target.clerkUserId))
      .returning();
    if (target.role !== saved.role) {
      await tx.insert(adminActivity).values({
        actorUserId: admin.clerkUserId,
        action: saved.role === "admin" ? "administrator_role_granted" : "account_role_updated",
        targetId: saved.clerkUserId,
      });
      await tx.insert(inAppNotifications).values({
        clerkUserId: saved.clerkUserId,
        subject: "Account permissions updated",
        body: `Your Airdrop Launchpad account role is now ${saved.role.replaceAll("_", " ")}.`,
        kind: "service",
      });
    }
    return saved;
  });
  if (!updated) throw new HttpError(404, "USER_NOT_FOUND", "Account not found.");
  res.json(UpdateAdminUserRoleResponse.parse(userView(updated, admin.clerkUserId, true)));
});

router.get("/admin/campaign-order", async (req, res): Promise<void> => {
  await requireAdmin(req);
  res.json(await adminCampaignOrder());
});

router.put("/admin/campaign-order", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const parsed = UpdateAdminCampaignOrderBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, "INVALID_CAMPAIGN_ORDER", "Choose an ordering mode and submit its campaign list.");
  const candidates = await db.select({ id: projectCampaigns.id }).from(projectCampaigns)
    .innerJoin(projects, eq(projectCampaigns.projectId, projects.id))
    .where(isNotNull(projectCampaigns.publishedSnapshot));
  const expectedIds = candidates.map((item) => item.id);
  const submitted = parsed.data.orderedCampaignIds;
  if (new Set(submitted).size !== submitted.length) {
    throw new HttpError(400, "DUPLICATE_CAMPAIGN_ORDER", "A campaign can appear only once in the manual order.");
  }
  if (parsed.data.mode === "manual" && (
    expectedIds.length !== submitted.length || expectedIds.some((id) => !submitted.includes(id))
  )) {
    throw new HttpError(409, "CAMPAIGN_ORDER_STALE", "The campaign list changed. Refresh the list and save the complete order again.");
  }
  await db.transaction(async (tx) => {
    await tx.insert(platformSettings).values({
      id: "primary",
      campaignSortMode: parsed.data.mode,
      updatedBy: admin.clerkUserId,
      updatedAt: new Date(),
    }).onConflictDoUpdate({
      target: platformSettings.id,
      set: { campaignSortMode: parsed.data.mode, updatedBy: admin.clerkUserId, updatedAt: new Date() },
    });
    if (parsed.data.mode === "manual") {
      for (const [displayOrder, campaignId] of submitted.entries()) {
        await tx.update(projectCampaigns).set({ displayOrder })
          .where(eq(projectCampaigns.id, campaignId));
      }
    }
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: parsed.data.mode === "manual" ? "campaign_display_order_updated" : "campaign_sort_mode_updated",
      targetId: null,
    });
  });
  res.json(UpdateAdminCampaignOrderResponse.parse(await adminCampaignOrder()));
});

export default router;
