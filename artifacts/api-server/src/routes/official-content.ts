import { and, asc, eq } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  CreateAdminFaqBody,
  CreateAdminFaqResponse,
  CreateAdminOfficialSocialAccountBody,
  CreateAdminOfficialSocialAccountResponse,
  DeleteAdminFaqParams,
  DeleteAdminFaqResponse,
  DeleteAdminOfficialSocialAccountParams,
  DeleteAdminOfficialSocialAccountResponse,
  GetPublicOfficialSocialAccountsResponse,
  ListPublicFaqsResponse,
  ListAdminFaqsResponse,
  ListAdminOfficialSocialAccountsResponse,
  ReorderAdminFaqsBody,
  ReorderAdminFaqsResponse,
  ReorderAdminOfficialSocialAccountsBody,
  ReorderAdminOfficialSocialAccountsResponse,
  RequestAdminOfficialSocialIconUploadBody,
  RequestAdminOfficialSocialIconUploadResponse,
  UpdateAdminFaqBody,
  UpdateAdminFaqParams,
  UpdateAdminFaqResponse,
  UpdateAdminOfficialSocialAccountBody,
  UpdateAdminOfficialSocialAccountParams,
  UpdateAdminOfficialSocialAccountResponse,
  type PublicFaq as ApiPublicFaq,
  type OfficialSocialAccount as ApiOfficialSocialAccount,
} from "@workspace/api-zod";
import {
  adminActivity,
  db,
  officialSocialAccounts,
  publicFaqs,
} from "@workspace/db";
import { requireAdmin } from "../lib/authz";
import {
  createProjectAssetReadUrl,
  createProjectAssetUpload,
  deleteProjectAsset,
  isValidProjectImageMetadata,
} from "../lib/project-asset-storage";
import { confirmOfficialSocialIcon } from "../lib/official-content-storage";
import { HttpError } from "../middlewares/errors";

const ASSET_SCOPE = "official-social-accounts";
const iconKeys = new Set([
  "globe", "link", "message-circle", "send", "at-sign", "camera",
  "video", "play", "users", "newspaper", "telegram", "x", "discord",
  "instagram", "facebook", "youtube", "medium", "linkedin",
]);

function parseId(value: unknown, label: string): string {
  const parsed = UpdateAdminOfficialSocialAccountParams.shape.accountId.safeParse(value);
  if (!parsed.success) throw new HttpError(400, `INVALID_${label.toUpperCase()}_ID`, `This ${label} identifier is invalid.`);
  return parsed.data;
}

function safeHttpsUrl(value: string): string {
  const trimmed = value.trim();
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) throw new Error("unsafe URL");
    return url.href;
  } catch {
    throw new HttpError(400, "INVALID_OFFICIAL_URL", "Enter a valid HTTPS link for the official account.");
  }
}

function validateIcon(input: { iconKey: string | null; iconPath: string | null }): void {
  if (input.iconKey !== null && !iconKeys.has(input.iconKey)) {
    throw new HttpError(400, "INVALID_OFFICIAL_ICON", "Select one of the available icons or upload a PNG, JPEG, or WebP image.");
  }
  if ((input.iconKey === null) === (input.iconPath === null)) {
    throw new HttpError(400, "INVALID_OFFICIAL_ICON", "Choose one icon from the catalog or upload a single icon image.");
  }
}

type SocialRow = typeof officialSocialAccounts.$inferSelect;
function socialAccountView(row: SocialRow, iconUrl: string | null): ApiOfficialSocialAccount {
  return {
    id: row.id,
    platform: row.platform,
    accountName: row.accountName,
    url: row.url,
    iconKey: row.iconKey,
    iconPath: row.iconPath,
    iconUrl,
    active: row.active,
    sortOrder: row.sortOrder,
    version: row.version,
  };
}

async function accountDto(row: SocialRow): Promise<ApiOfficialSocialAccount> {
  const iconUrl = row.iconPath
    ? await createProjectAssetReadUrl(row.iconPath, ASSET_SCOPE).catch(() => null)
    : null;
  return socialAccountView(row, iconUrl);
}

function faqView(row: typeof publicFaqs.$inferSelect): ApiPublicFaq {
  return {
    id: row.id,
    question: row.question,
    answer: row.answer,
    category: row.category,
    active: row.active,
    sortOrder: row.sortOrder,
    version: row.version,
  };
}

function normalizeFaq(input: { question: string; answer: string; category: string; active: boolean; sortOrder: number }) {
  return {
    question: input.question.trim(),
    answer: input.answer.trim(),
    category: input.category.trim(),
    active: input.active,
    sortOrder: input.sortOrder,
  };
}

export function createOfficialContentRouter(database: typeof db = db): IRouter {
  const router: IRouter = Router();

  router.get("/site/official-social-accounts", async (_req, res) => {
    res.setHeader("Cache-Control", "public, max-age=10");
    const rows = await database.select().from(officialSocialAccounts)
      .where(eq(officialSocialAccounts.active, true))
      .orderBy(asc(officialSocialAccounts.sortOrder), asc(officialSocialAccounts.createdAt));
    const items = await Promise.all(rows.map(async (row) => {
      try {
        const url = safeHttpsUrl(row.url);
        return { ...(await accountDto(row)), url };
      } catch { return null; }
    }));
    res.json(GetPublicOfficialSocialAccountsResponse.parse({ items: items.filter((item): item is NonNullable<typeof item> => item !== null) }));
  });
  router.get("/admin/official-social-accounts", async (req, res) => {
    await requireAdmin(req, database);
    res.setHeader("Cache-Control", "no-store");
    const rows = await database.select().from(officialSocialAccounts)
      .orderBy(asc(officialSocialAccounts.sortOrder), asc(officialSocialAccounts.createdAt));
    const items = await Promise.all(rows.map(accountDto));
    res.json(ListAdminOfficialSocialAccountsResponse.parse({ items }));
  });
  router.post("/admin/official-social-accounts", async (req, res) => {
    const admin = await requireAdmin(req, database);
    const parsed = CreateAdminOfficialSocialAccountBody.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, "INVALID_OFFICIAL_ACCOUNT", "Review the platform, account name, HTTPS link, icon and display order.");
    validateIcon(parsed.data);
    const platform = parsed.data.platform.trim();
    const accountName = parsed.data.accountName.trim();
    if (!platform || !accountName) throw new HttpError(400, "INVALID_OFFICIAL_ACCOUNT", "Enter both a platform name and account name.");
    const uploadedIconPath = parsed.data.iconPath?.trim() || null;
    const iconPath = uploadedIconPath ? await confirmOfficialSocialIcon(uploadedIconPath) : null;
    const [row] = await database.transaction(async (tx) => {
      const [created] = await tx.insert(officialSocialAccounts).values({
        platform,
        accountName,
        url: safeHttpsUrl(parsed.data.url),
        iconKey: parsed.data.iconKey,
        iconPath,
        active: parsed.data.active,
        sortOrder: parsed.data.sortOrder,
        updatedBy: admin.clerkUserId,
      }).returning();
      await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "official_social_account_created", targetId: created.id });
      return [created];
    });
    res.status(201).json(CreateAdminOfficialSocialAccountResponse.parse(await accountDto(row)));
  });
  router.patch("/admin/official-social-accounts/:accountId", async (req, res) => {
    const admin = await requireAdmin(req, database);
    const accountId = parseId(req.params.accountId, "official_account");
    const parsed = UpdateAdminOfficialSocialAccountBody.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, "INVALID_OFFICIAL_ACCOUNT", "Review the account fields and reload if another Admin changed this record.");
    validateIcon(parsed.data);
    const platform = parsed.data.platform.trim();
    const accountName = parsed.data.accountName.trim();
    if (!platform || !accountName) throw new HttpError(400, "INVALID_OFFICIAL_ACCOUNT", "Enter both a platform name and account name.");
    const uploadedIconPath = parsed.data.iconPath?.trim() || null;
    const [existingAccount] = await database.select().from(officialSocialAccounts)
      .where(eq(officialSocialAccounts.id, accountId)).limit(1);
    if (!existingAccount) throw new HttpError(404, "OFFICIAL_ACCOUNT_NOT_FOUND", "The official account no longer exists.");
    const iconPath = uploadedIconPath
      ? uploadedIconPath === existingAccount.iconPath
        ? uploadedIconPath
        : await confirmOfficialSocialIcon(uploadedIconPath)
      : null;
    const [saved] = await database.transaction(async (tx) => {
      const [updated] = await tx.update(officialSocialAccounts).set({
        platform, accountName, url: safeHttpsUrl(parsed.data.url),
        iconKey: parsed.data.iconKey, iconPath,
        active: parsed.data.active, sortOrder: parsed.data.sortOrder,
        version: parsed.data.expectedVersion + 1,
        updatedBy: admin.clerkUserId, updatedAt: new Date(),
      }).where(and(
        eq(officialSocialAccounts.id, accountId),
        eq(officialSocialAccounts.version, parsed.data.expectedVersion),
      )).returning();
      if (!updated) {
        const [existing] = await tx.select({ id: officialSocialAccounts.id }).from(officialSocialAccounts).where(eq(officialSocialAccounts.id, accountId)).limit(1);
        throw new HttpError(existing ? 409 : 404, existing ? "OFFICIAL_ACCOUNT_CHANGED" : "OFFICIAL_ACCOUNT_NOT_FOUND", existing ? "This account changed elsewhere. Reload the list and reapply your edit." : "The official account no longer exists.");
      }
      await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "official_social_account_updated", targetId: updated.id });
      return [updated];
    });
    if (existingAccount.iconPath && existingAccount.iconPath !== saved.iconPath) {
      await deleteProjectAsset(existingAccount.iconPath, ASSET_SCOPE).catch(() => undefined);
    }
    res.json(UpdateAdminOfficialSocialAccountResponse.parse(await accountDto(saved)));
  });
  router.delete("/admin/official-social-accounts/:accountId", async (req, res) => {
    const admin = await requireAdmin(req, database);
    const params = DeleteAdminOfficialSocialAccountParams.safeParse(req.params);
    if (!params.success) throw new HttpError(400, "INVALID_OFFICIAL_ACCOUNT_ID", "This official account identifier is invalid.");
    const [deleted] = await database.transaction(async (tx) => {
      const [row] = await tx.delete(officialSocialAccounts).where(eq(officialSocialAccounts.id, params.data.accountId)).returning();
      if (!row) throw new HttpError(404, "OFFICIAL_ACCOUNT_NOT_FOUND", "The official account no longer exists.");
      await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "official_social_account_deleted", targetId: row.id });
      return [row];
    });
    if (deleted.iconPath) await deleteProjectAsset(deleted.iconPath, ASSET_SCOPE).catch(() => undefined);
    res.json(DeleteAdminOfficialSocialAccountResponse.parse({ deleted: true }));
  });
  router.put("/admin/official-social-accounts/order", async (req, res) => {
    const admin = await requireAdmin(req, database);
    const parsed = ReorderAdminOfficialSocialAccountsBody.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, "INVALID_OFFICIAL_ACCOUNT_ORDER", "Reload the account list and submit one complete ordered list.");
    const current = await database.select({ id: officialSocialAccounts.id, version: officialSocialAccounts.version }).from(officialSocialAccounts);
    const ids = parsed.data.items.map((item) => item.id);
    if (new Set(ids).size !== ids.length || current.length !== ids.length || current.some((row) => !ids.includes(row.id))) {
      throw new HttpError(409, "OFFICIAL_ACCOUNT_ORDER_CHANGED", "The account list changed elsewhere. Reload before saving the order.");
    }
    const currentVersions = new Map(current.map((row) => [row.id, row.version]));
    const items = await database.transaction(async (tx) => {
      for (const [sortOrder, item] of parsed.data.items.entries()) {
        const expectedVersion = currentVersions.get(item.id);
        const [updated] = await tx.update(officialSocialAccounts).set({
          sortOrder, version: (expectedVersion ?? 0) + 1, updatedBy: admin.clerkUserId, updatedAt: new Date(),
        }).where(and(eq(officialSocialAccounts.id, item.id), eq(officialSocialAccounts.version, expectedVersion ?? -1))).returning({ id: officialSocialAccounts.id });
        if (!updated) throw new HttpError(409, "OFFICIAL_ACCOUNT_ORDER_CHANGED", "An account changed while saving. Reload before trying again.");
      }
      await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "official_social_accounts_reordered", targetId: "all" });
      return tx.select().from(officialSocialAccounts).orderBy(asc(officialSocialAccounts.sortOrder), asc(officialSocialAccounts.createdAt));
    });
    const result = await Promise.all(items.map(accountDto));
    res.json(ReorderAdminOfficialSocialAccountsResponse.parse({ items: result }));
  });
  router.post("/admin/official-social-accounts/icon-upload", async (req, res) => {
    await requireAdmin(req, database);
    const parsed = RequestAdminOfficialSocialIconUploadBody.safeParse(req.body);
    if (!parsed.success || !isValidProjectImageMetadata(parsed.data?.contentType, parsed.data?.size ?? 0)) {
      throw new HttpError(400, "INVALID_OFFICIAL_ICON_UPLOAD", "Upload a PNG, JPEG, or WebP icon no larger than 5 MB.");
    }
    const result = await createProjectAssetUpload(ASSET_SCOPE);
    res.json(RequestAdminOfficialSocialIconUploadResponse.parse(result));
  });

  router.get("/site/faqs", async (_req, res) => {
    res.setHeader("Cache-Control", "public, max-age=10");
    const rows = await database.select().from(publicFaqs).where(eq(publicFaqs.active, true))
      .orderBy(asc(publicFaqs.sortOrder), asc(publicFaqs.createdAt));
    res.json(ListPublicFaqsResponse.parse({ items: rows.map(faqView) }));
  });
  router.get("/admin/faqs", async (req, res) => {
    await requireAdmin(req, database);
    res.setHeader("Cache-Control", "no-store");
    const rows = await database.select().from(publicFaqs).orderBy(asc(publicFaqs.sortOrder), asc(publicFaqs.createdAt));
    res.json(ListAdminFaqsResponse.parse({ items: rows.map(faqView) }));
  });
  router.post("/admin/faqs", async (req, res) => {
    const admin = await requireAdmin(req, database);
    const parsed = CreateAdminFaqBody.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, "INVALID_FAQ", "Review the question, answer, category and display order.");
    const [row] = await database.transaction(async (tx) => {
      const [created] = await tx.insert(publicFaqs).values({ ...normalizeFaq(parsed.data), updatedBy: admin.clerkUserId }).returning();
      await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "faq_created", targetId: created.id });
      return [created];
    });
    res.status(201).json(CreateAdminFaqResponse.parse(faqView(row)));
  });
  router.patch("/admin/faqs/:faqId", async (req, res) => {
    const admin = await requireAdmin(req, database);
    const faqId = parseId(req.params.faqId, "faq");
    const parsed = UpdateAdminFaqBody.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, "INVALID_FAQ", "Review the FAQ fields and reload if another Admin changed this record.");
    const [saved] = await database.transaction(async (tx) => {
      const [updated] = await tx.update(publicFaqs).set({
        ...normalizeFaq(parsed.data),
        version: parsed.data.expectedVersion + 1,
        updatedBy: admin.clerkUserId,
        updatedAt: new Date(),
      }).where(and(eq(publicFaqs.id, faqId), eq(publicFaqs.version, parsed.data.expectedVersion))).returning();
      if (!updated) {
        const [existing] = await tx.select({ id: publicFaqs.id }).from(publicFaqs).where(eq(publicFaqs.id, faqId)).limit(1);
        throw new HttpError(existing ? 409 : 404, existing ? "FAQ_CHANGED" : "FAQ_NOT_FOUND", existing ? "This FAQ changed elsewhere. Reload and reapply your edit." : "The FAQ no longer exists.");
      }
      await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "faq_updated", targetId: updated.id });
      return [updated];
    });
    res.json(UpdateAdminFaqResponse.parse(faqView(saved)));
  });
  router.delete("/admin/faqs/:faqId", async (req, res) => {
    const admin = await requireAdmin(req, database);
    const params = DeleteAdminFaqParams.safeParse(req.params);
    if (!params.success) throw new HttpError(400, "INVALID_FAQ_ID", "This FAQ identifier is invalid.");
    await database.transaction(async (tx) => {
      const [deleted] = await tx.delete(publicFaqs).where(eq(publicFaqs.id, params.data.faqId)).returning({ id: publicFaqs.id });
      if (!deleted) throw new HttpError(404, "FAQ_NOT_FOUND", "The FAQ no longer exists.");
      await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "faq_deleted", targetId: deleted.id });
    });
    res.json(DeleteAdminFaqResponse.parse({ deleted: true }));
  });
  router.put("/admin/faqs/order", async (req, res) => {
    const admin = await requireAdmin(req, database);
    const parsed = ReorderAdminFaqsBody.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, "INVALID_FAQ_ORDER", "Reload the FAQ list and submit one complete ordered list.");
    const current = await database.select({ id: publicFaqs.id, version: publicFaqs.version }).from(publicFaqs);
    const ids = parsed.data.items.map((item) => item.id);
    if (new Set(ids).size !== ids.length || current.length !== ids.length || current.some((row) => !ids.includes(row.id))) {
      throw new HttpError(409, "FAQ_ORDER_CHANGED", "The FAQ list changed elsewhere. Reload before saving the order.");
    }
    const currentVersions = new Map(current.map((row) => [row.id, row.version]));
    const items = await database.transaction(async (tx) => {
      for (const [sortOrder, item] of parsed.data.items.entries()) {
        const expectedVersion = currentVersions.get(item.id);
        const [updated] = await tx.update(publicFaqs).set({
          sortOrder, version: (expectedVersion ?? 0) + 1, updatedBy: admin.clerkUserId, updatedAt: new Date(),
        }).where(and(eq(publicFaqs.id, item.id), eq(publicFaqs.version, expectedVersion ?? -1))).returning({ id: publicFaqs.id });
        if (!updated) throw new HttpError(409, "FAQ_ORDER_CHANGED", "An FAQ changed while saving. Reload before trying again.");
      }
      await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "faqs_reordered", targetId: "all" });
      return tx.select().from(publicFaqs).orderBy(asc(publicFaqs.sortOrder), asc(publicFaqs.createdAt));
    });
    res.json(ReorderAdminFaqsResponse.parse({ items: items.map(faqView) }));
  });
  return router;
}

export default createOfficialContentRouter();
