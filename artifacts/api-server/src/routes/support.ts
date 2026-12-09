import { Router, type IRouter } from "express";
import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import {
  CreateSupportConversationBody,
  CreateSupportConversationResponse,
  ListSupportConversationsResponse,
  ListSupportMessagesParams,
  ListSupportMessagesResponse,
  PostSupportMessageBody,
  PostSupportMessageParams,
  PostSupportMessageResponse,
  UpdateSupportConversationStatusBody,
  UpdateSupportConversationStatusParams,
  UpdateSupportConversationStatusResponse,
} from "@workspace/api-zod";
import {
  adminActivity,
  appUsers,
  db,
  inAppNotifications,
  projectCampaigns,
  projects,
  supportMessages,
  supportThreads,
} from "@workspace/db";
import { requireAdmin } from "../lib/authz";
import { requireCompletedOnboarding } from "../lib/telegram-onboarding";
import { canAccessSupportConversation, isSupportAdministrator } from "../lib/support-access";
import { HttpError } from "../middlewares/errors";

const router: IRouter = Router();
const ADMIN_ROLES = ["admin", "super_admin"] as const;

async function readConversation(conversationId: string) {
  const [row] = await db.select({
    thread: supportThreads,
    createdByEmail: appUsers.email,
    projectName: projects.name,
    campaignName: projectCampaigns.name,
  }).from(supportThreads)
    .innerJoin(appUsers, eq(supportThreads.createdBy, appUsers.clerkUserId))
    .leftJoin(projectCampaigns, eq(supportThreads.campaignId, projectCampaigns.id))
    .leftJoin(projects, or(
      eq(supportThreads.projectId, projects.id),
      eq(projectCampaigns.projectId, projects.id),
    ))
    .where(eq(supportThreads.id, conversationId))
    .limit(1);
  if (!row) return null;
  return CreateSupportConversationResponse.parse({
    id: row.thread.id,
    createdBy: row.thread.createdBy,
    createdByEmail: row.createdByEmail,
    category: row.thread.category,
    subject: row.thread.subject,
    projectId: row.thread.projectId,
    campaignId: row.thread.campaignId,
    projectName: row.projectName,
    campaignName: row.campaignName,
    status: row.thread.status,
    lastMessageAt: row.thread.lastMessageAt.toISOString(),
    createdAt: row.thread.createdAt.toISOString(),
    updatedAt: row.thread.updatedAt.toISOString(),
  });
}

async function notifyAdmins(
  transaction: Parameters<Parameters<typeof db.transaction>[0]>[0],
  subject: string,
  body: string,
): Promise<void> {
  const administrators = await transaction.select({ clerkUserId: appUsers.clerkUserId }).from(appUsers)
    .where(and(inArray(appUsers.role, [...ADMIN_ROLES]), eq(appUsers.status, "active")));
  if (!administrators.length) return;
  await transaction.insert(inAppNotifications).values(administrators.map(({ clerkUserId }) => ({
    clerkUserId,
    subject,
    body,
    kind: "service" as const,
  })));
}

router.get("/support/conversations", async (req, res): Promise<void> => {
  const account = await requireCompletedOnboarding(req);
  const adminMode = isSupportAdministrator(account.role);
  const rows = await db.select({
    thread: supportThreads,
    createdByEmail: appUsers.email,
    projectName: projects.name,
    campaignName: projectCampaigns.name,
  }).from(supportThreads)
    .innerJoin(appUsers, eq(supportThreads.createdBy, appUsers.clerkUserId))
    .leftJoin(projectCampaigns, eq(supportThreads.campaignId, projectCampaigns.id))
    .leftJoin(projects, or(
      eq(supportThreads.projectId, projects.id),
      eq(projectCampaigns.projectId, projects.id),
    ))
    .where(adminMode ? undefined : eq(supportThreads.createdBy, account.clerkUserId))
    .orderBy(desc(supportThreads.lastMessageAt))
    .limit(adminMode ? 500 : 100);
  res.json(ListSupportConversationsResponse.parse({
    items: rows.map(({ thread, createdByEmail, projectName, campaignName }) => ({
      id: thread.id,
      createdBy: thread.createdBy,
      createdByEmail,
      category: thread.category,
      subject: thread.subject,
      projectId: thread.projectId,
      campaignId: thread.campaignId,
      projectName,
      campaignName,
      status: thread.status,
      lastMessageAt: thread.lastMessageAt.toISOString(),
      createdAt: thread.createdAt.toISOString(),
      updatedAt: thread.updatedAt.toISOString(),
    })),
  }));
});

router.post("/support/conversations", async (req, res): Promise<void> => {
  const account = await requireCompletedOnboarding(req);
  const parsed = CreateSupportConversationBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, "INVALID_SUPPORT_CONVERSATION", "Enter a category, subject, and message.");
  const subject = parsed.data.subject.trim();
  const body = parsed.data.body.trim();
  if (subject.length < 3 || !body) {
    throw new HttpError(400, "INVALID_SUPPORT_CONVERSATION", "Enter a category, subject, and message.");
  }
  const isAdmin = isSupportAdministrator(account.role);
  if ((parsed.data.projectId || parsed.data.campaignId) && !isAdmin && account.role !== "project_owner") {
    throw new HttpError(403, "PROJECT_OWNER_REQUIRED", "Only an approved project owner can attach a listing or campaign to a support conversation.");
  }
  if (parsed.data.projectId) {
    const [project] = await db.select({ ownerUserId: projects.ownerUserId }).from(projects)
      .where(eq(projects.id, parsed.data.projectId)).limit(1);
    if (!project || (!isAdmin && project.ownerUserId !== account.clerkUserId)) {
      throw new HttpError(404, "PROJECT_CONTEXT_NOT_FOUND", "That project is not available to this account.");
    }
  }
  if (parsed.data.campaignId) {
    const [campaign] = await db.select({ ownerUserId: projectCampaigns.ownerUserId, projectId: projectCampaigns.projectId })
      .from(projectCampaigns)
      .where(eq(projectCampaigns.id, parsed.data.campaignId))
      .limit(1);
    if (!campaign || (!isAdmin && campaign.ownerUserId !== account.clerkUserId)) {
      throw new HttpError(404, "CAMPAIGN_CONTEXT_NOT_FOUND", "That campaign is not available to this account.");
    }
    if (parsed.data.projectId && campaign.projectId !== parsed.data.projectId) {
      throw new HttpError(400, "CAMPAIGN_PROJECT_MISMATCH", "The selected campaign does not belong to the selected project.");
    }
  }
  const createdAt = new Date();
  const conversationId = await db.transaction(async (tx) => {
    const [thread] = await tx.insert(supportThreads).values({
      createdBy: account.clerkUserId,
      category: parsed.data.category,
      subject,
      projectId: parsed.data.projectId ?? null,
      campaignId: parsed.data.campaignId ?? null,
      status: "open",
      lastMessageAt: createdAt,
      createdAt,
      updatedAt: createdAt,
    }).returning({ id: supportThreads.id });
    await tx.insert(supportMessages).values({
      threadId: thread.id,
      senderUserId: account.clerkUserId,
      body,
      createdAt,
    });
    await notifyAdmins(tx, `New ${parsed.data.category} support request`, `${subject}: ${body.slice(0, 500)}`);
    return thread.id;
  });
  const conversation = await readConversation(conversationId);
  if (!conversation) throw new HttpError(500, "SUPPORT_CONVERSATION_UNAVAILABLE", "The conversation was saved but could not be read back.");
  res.status(201).json(CreateSupportConversationResponse.parse(conversation));
});

router.get("/support/conversations/:conversationId/messages", async (req, res): Promise<void> => {
  const account = await requireCompletedOnboarding(req);
  const params = ListSupportMessagesParams.safeParse(req.params);
  if (!params.success) throw new HttpError(404, "SUPPORT_CONVERSATION_NOT_FOUND", "Conversation not found.");
  const conversation = await readConversation(params.data.conversationId);
  if (!conversation) throw new HttpError(404, "SUPPORT_CONVERSATION_NOT_FOUND", "Conversation not found.");
  if (!canAccessSupportConversation(account.clerkUserId, account.role, conversation.createdBy)) {
    throw new HttpError(404, "SUPPORT_CONVERSATION_NOT_FOUND", "Conversation not found.");
  }
  const rows = await db.select({
    message: supportMessages,
    email: appUsers.email,
    role: appUsers.role,
  }).from(supportMessages)
    .innerJoin(appUsers, eq(supportMessages.senderUserId, appUsers.clerkUserId))
    .where(eq(supportMessages.threadId, params.data.conversationId))
    .orderBy(asc(supportMessages.createdAt));
  res.json(ListSupportMessagesResponse.parse({
    conversation,
    items: rows.map(({ message, email, role }) => ({
      id: message.id,
      conversationId: message.threadId,
      senderUserId: message.senderUserId,
      senderEmail: email,
      senderRole: role,
      body: message.body,
      createdAt: message.createdAt.toISOString(),
    })),
  }));
});

router.post("/support/conversations/:conversationId/messages", async (req, res): Promise<void> => {
  const account = await requireCompletedOnboarding(req);
  const params = PostSupportMessageParams.safeParse(req.params);
  const parsed = PostSupportMessageBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "SUPPORT_CONVERSATION_NOT_FOUND", "Conversation not found.");
  if (!parsed.success || !parsed.data.body.trim()) {
    throw new HttpError(400, "INVALID_SUPPORT_MESSAGE", "Write a message before sending.");
  }
  const [thread] = await db.select().from(supportThreads).where(eq(supportThreads.id, params.data.conversationId)).limit(1);
  if (!thread) throw new HttpError(404, "SUPPORT_CONVERSATION_NOT_FOUND", "Conversation not found.");
  const isAdmin = isSupportAdministrator(account.role);
  if (!canAccessSupportConversation(account.clerkUserId, account.role, thread.createdBy)) {
    throw new HttpError(404, "SUPPORT_CONVERSATION_NOT_FOUND", "Conversation not found.");
  }
  const createdAt = new Date();
  const [message] = await db.transaction(async (tx) => {
    const [saved] = await tx.insert(supportMessages).values({
      threadId: thread.id,
      senderUserId: account.clerkUserId,
      body: parsed.data.body.trim(),
      createdAt,
    }).returning();
    await tx.update(supportThreads).set({
      lastMessageAt: createdAt,
      updatedAt: createdAt,
      ...(!isAdmin ? { status: "open" } : {}),
    }).where(eq(supportThreads.id, thread.id));
    if (isAdmin) {
      await tx.insert(adminActivity).values({
        actorUserId: account.clerkUserId,
        action: "support_message_sent",
        targetId: thread.id,
      });
      await tx.insert(inAppNotifications).values({
        clerkUserId: thread.createdBy,
        subject: "Admin replied to your support conversation",
        body: `${thread.subject}: ${parsed.data.body.trim().slice(0, 500)}`,
        kind: "service",
      });
    } else {
      await notifyAdmins(tx, "New reply in support conversation", `${thread.subject}: ${parsed.data.body.trim().slice(0, 500)}`);
    }
    return [saved];
  });
  res.status(201).json(PostSupportMessageResponse.parse({
    id: message.id,
    conversationId: message.threadId,
    senderUserId: account.clerkUserId,
    senderEmail: account.email,
    senderRole: account.role,
    body: message.body,
    createdAt: message.createdAt.toISOString(),
  }));
});

router.patch("/admin/support/conversations/:conversationId/status", async (req, res): Promise<void> => {
  const admin = await requireAdmin(req);
  const params = UpdateSupportConversationStatusParams.safeParse(req.params);
  const parsed = UpdateSupportConversationStatusBody.safeParse(req.body);
  if (!params.success) throw new HttpError(404, "SUPPORT_CONVERSATION_NOT_FOUND", "Conversation not found.");
  if (!parsed.success) throw new HttpError(400, "INVALID_SUPPORT_STATUS", "Choose open or resolved.");
  const thread = await db.transaction(async (tx) => {
    const [updated] = await tx.update(supportThreads).set({ status: parsed.data.status, updatedAt: new Date() })
      .where(eq(supportThreads.id, params.data.conversationId))
      .returning({ id: supportThreads.id, createdBy: supportThreads.createdBy });
    if (!updated) return null;
    await tx.insert(adminActivity).values({
      actorUserId: admin.clerkUserId,
      action: parsed.data.status === "resolved" ? "support_conversation_resolved" : "support_conversation_reopened",
      targetId: updated.id,
    });
    await tx.insert(inAppNotifications).values({
      clerkUserId: updated.createdBy,
      subject: parsed.data.status === "resolved" ? "Support conversation resolved" : "Support conversation reopened",
      body: parsed.data.status === "resolved" ? "Admin marked your support conversation as resolved." : "Admin reopened your support conversation.",
      kind: "service",
    });
    return updated;
  });
  if (!thread) throw new HttpError(404, "SUPPORT_CONVERSATION_NOT_FOUND", "Conversation not found.");
  const conversation = await readConversation(thread.id);
  if (!conversation) throw new HttpError(500, "SUPPORT_CONVERSATION_UNAVAILABLE", "The conversation update could not be confirmed.");
  res.json(UpdateSupportConversationStatusResponse.parse(conversation));
});

export default router;
