import { asc, and, eq, inArray, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  CreateAdminSafetyGuideSectionBody,
  CreateAdminSafetyGuideSectionResponse,
  CreateAdminSafetyGuideWarningBody,
  CreateAdminSafetyGuideWarningResponse,
  DeleteAdminSafetyGuideSectionParams,
  DeleteAdminSafetyGuideSectionResponse,
  DeleteAdminSafetyGuideWarningParams,
  DeleteAdminSafetyGuideWarningResponse,
  GetAdminSafetyGuideDraftResponse,
  GetPublicSafetyGuideResponse,
  PublishAdminSafetyGuideBody,
  PublishAdminSafetyGuideResponse,
  ReorderAdminSafetyGuideSectionsBody,
  ReorderAdminSafetyGuideSectionsResponse,
  ReorderAdminSafetyGuideWarningsBody,
  ReorderAdminSafetyGuideWarningsResponse,
  RequestAdminSafetyGuideMediaUploadBody,
  RequestAdminSafetyGuideMediaUploadResponse,
  SetAdminSafetyGuideFaqsBody,
  SetAdminSafetyGuideFaqsResponse,
  UnpublishAdminSafetyGuideBody,
  UnpublishAdminSafetyGuideResponse,
  UpdateAdminSafetyGuideMetadataBody,
  UpdateAdminSafetyGuideMetadataResponse,
  UpdateAdminSafetyGuideSectionBody,
  UpdateAdminSafetyGuideSectionParams,
  UpdateAdminSafetyGuideSectionResponse,
  UpdateAdminSafetyGuideWarningBody,
  UpdateAdminSafetyGuideWarningParams,
  UpdateAdminSafetyGuideWarningResponse,
  type SafetyGuideSectionInput,
} from "@workspace/api-zod";
import {
  adminActivity,
  db,
  publicFaqs,
  safetyGuideFaqs,
  safetyGuideRevisions,
  safetyGuideSections,
  safetyGuideState,
  safetyGuideWarnings,
} from "@workspace/db";
import { requireAdmin } from "../lib/authz";
import { HttpError } from "../middlewares/errors";
import {
  adminSafetyGuideDraft,
  cloneGuideRevision,
  publicSafetyGuide,
  requireDraftRevision,
  requireSafetyGuideState,
} from "../lib/safety-guide-service";
import { confirmSafetyGuideMedia, requestSafetyGuideMediaUpload } from "../lib/safety-guide-storage";
import { isValidProjectImageMetadata } from "../lib/project-asset-storage";

const SECTION_ICONS = new Set([
  "shield-check", "search-check", "key-round", "fingerprint", "link-2-off",
  "layers-3", "user-round-shield", "messages-square", "clipboard-check", "life-buoy",
  "globe", "link", "wallet", "lock", "alert-triangle", "file-check", "circle-help",
]);

function valid<T>(schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } }, value: unknown, code: string, message: string): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new HttpError(400, code, message);
  return parsed.data;
}

function parseId(value: unknown, schema: { safeParse(value: unknown): { success: true; data: string } | { success: false } }): string {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new HttpError(400, "INVALID_SAFETY_GUIDE_ID", "This guide item identifier is invalid.");
  return parsed.data;
}

function cleanSection(input: SafetyGuideSectionInput): SafetyGuideSectionInput {
  const heading = input.heading.trim();
  const body = input.body.trim();
  const iconKey = input.iconKey?.trim() || null;
  const iconPath = input.iconPath?.trim() || null;
  const imagePath = input.imagePath?.trim() || null;
  const imageAlt = input.imageAlt?.trim() || null;
  if (!heading || !body) throw new HttpError(400, "INVALID_SAFETY_SECTION", "Enter a section heading and safety guidance.");
  if (iconKey && !SECTION_ICONS.has(iconKey)) throw new HttpError(400, "INVALID_SAFETY_ICON", "Choose a supported guide icon or upload an icon.");
  if (iconKey && iconPath) throw new HttpError(400, "INVALID_SAFETY_ICON", "Choose one icon from the catalog or upload one icon image.");
  if (imagePath && !imageAlt) throw new HttpError(400, "INVALID_SAFETY_IMAGE_ALT", "Add a short description for the section image.");
  return { ...input, heading, body, iconKey, iconPath, imagePath, imageAlt };
}

async function confirmSectionMedia(
  input: SafetyGuideSectionInput,
  old?: { iconPath: string | null; imagePath: string | null },
): Promise<SafetyGuideSectionInput> {
  const cleaned = cleanSection(input);
  const iconPath = cleaned.iconPath && cleaned.iconPath !== old?.iconPath
    ? await confirmSafetyGuideMedia(cleaned.iconPath, "icon")
    : cleaned.iconPath;
  const imagePath = cleaned.imagePath && cleaned.imagePath !== old?.imagePath
    ? await confirmSafetyGuideMedia(cleaned.imagePath, "image")
    : cleaned.imagePath;
  return { ...cleaned, iconPath, imagePath };
}

export function createSafetyGuideRouter(database: typeof db = db): IRouter {
const router: IRouter = Router();
router.get("/site/safety-guide", async (_req, res) => {
  const guide = await publicSafetyGuide(database);
  res.setHeader("Cache-Control", "public, max-age=10");
  res.json(GetPublicSafetyGuideResponse.parse(guide));
});

router.get("/admin/safety-guide/draft", async (req, res) => {
  await requireAdmin(req, database);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.json(GetAdminSafetyGuideDraftResponse.parse(await adminSafetyGuideDraft(database)));
});

router.patch("/admin/safety-guide/draft", async (req, res) => {
  const admin = await requireAdmin(req, database);
  const body = valid(UpdateAdminSafetyGuideMetadataBody, req.body, "INVALID_SAFETY_GUIDE_METADATA", "Enter a guide title, search description and current draft version.");
  const saved = await database.transaction(async (tx) => {
    const [state] = await tx.select().from(safetyGuideState).where(eq(safetyGuideState.id, "primary")).for("update").limit(1);
    if (!state?.draftRevisionId) throw new HttpError(503, "SAFETY_GUIDE_DRAFT_UNAVAILABLE", "The editable safety guide draft is unavailable.");
    const [revision] = await tx.select().from(safetyGuideRevisions)
      .where(eq(safetyGuideRevisions.id, state.draftRevisionId)).for("update").limit(1);
    if (!revision || revision.status !== "draft") throw new HttpError(409, "SAFETY_GUIDE_DRAFT_CHANGED", "The guide draft changed. Reload and retry.");
    if (revision.version !== body.expectedVersion) throw new HttpError(409, "SAFETY_GUIDE_DRAFT_CHANGED", "The guide draft changed in another session. Reload before saving.");
    const title = body.title.trim();
    const metaDescription = body.metaDescription.trim();
    if (!title || !metaDescription) throw new HttpError(400, "INVALID_SAFETY_GUIDE_METADATA", "Enter both a guide title and search description.");
    const [updated] = await tx.update(safetyGuideRevisions).set({
      title, metaDescription, version: revision.version + 1, updatedAt: new Date(),
    }).where(and(eq(safetyGuideRevisions.id, revision.id), eq(safetyGuideRevisions.version, body.expectedVersion))).returning();
    if (!updated) throw new HttpError(409, "SAFETY_GUIDE_DRAFT_CHANGED", "The guide draft changed in another session. Reload before saving.");
    await tx.update(safetyGuideState).set({ version: state.version + 1, updatedBy: admin.clerkUserId, updatedAt: new Date() })
      .where(and(eq(safetyGuideState.id, "primary"), eq(safetyGuideState.version, state.version)));
    await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "safety_guide.metadata_updated", targetId: revision.id });
    return updated;
  });
  res.json(UpdateAdminSafetyGuideMetadataResponse.parse(await adminSafetyGuideDraft(database)));
});

router.post("/admin/safety-guide/draft/sections", async (req, res) => {
  const admin = await requireAdmin(req, database);
  const body = valid(CreateAdminSafetyGuideSectionBody, req.body, "INVALID_SAFETY_SECTION", "Review the section heading, content, icon, image and display order.");
  const input = await confirmSectionMedia(body);
  const revision = await requireDraftRevision(database);
  const [row] = await database.transaction(async (tx) => {
    const [state] = await tx.select().from(safetyGuideState).where(eq(safetyGuideState.id, "primary")).for("update").limit(1);
    if (state?.draftRevisionId !== revision.id) throw new HttpError(409, "SAFETY_GUIDE_DRAFT_CHANGED", "The guide changed while you edited it. Reload and try again.");
    const [created] = await tx.insert(safetyGuideSections).values({
      revisionId: revision.id, heading: input.heading, body: input.body, iconKey: input.iconKey,
      iconPath: input.iconPath, imagePath: input.imagePath, imageAlt: input.imageAlt,
      active: input.active, sortOrder: input.sortOrder,
    }).returning();
    await tx.update(safetyGuideRevisions).set({ version: sql`${safetyGuideRevisions.version} + 1`, updatedAt: new Date() })
      .where(and(eq(safetyGuideRevisions.id, revision.id), eq(safetyGuideRevisions.version, revision.version)));
    await tx.update(safetyGuideState).set({ version: state.version + 1, updatedBy: admin.clerkUserId, updatedAt: new Date() })
      .where(and(eq(safetyGuideState.id, "primary"), eq(safetyGuideState.version, state.version)));
    await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "safety_guide.section_created", targetId: created.id });
    return [created];
  });
  const dto = (await adminSafetyGuideDraft(database)).sections.find((item) => item.id === row.id);
  if (!dto) throw new HttpError(500, "SAFETY_SECTION_UNAVAILABLE", "The new safety section could not be read back.");
  res.status(201).json(CreateAdminSafetyGuideSectionResponse.parse(dto));
});

router.put("/admin/safety-guide/draft/sections/order", async (req, res) => {
  const admin = await requireAdmin(req, database);
  const body = valid(ReorderAdminSafetyGuideSectionsBody, req.body, "INVALID_SAFETY_SECTION_ORDER", "Reload and submit the complete section order.");
  const revision = await requireDraftRevision(database);
  const ids = body.items.map((item) => item.id);
  if (new Set(ids).size !== ids.length) throw new HttpError(400, "INVALID_SAFETY_SECTION_ORDER", "Each section must appear once in the order.");
  await database.transaction(async (tx) => {
    const [state] = await tx.select().from(safetyGuideState).where(eq(safetyGuideState.id, "primary")).for("update").limit(1);
    if (state?.draftRevisionId !== revision.id) throw new HttpError(409, "SAFETY_GUIDE_DRAFT_CHANGED", "The guide changed. Reload before reordering.");
    const current = await tx.select().from(safetyGuideSections).where(eq(safetyGuideSections.revisionId, revision.id)).for("update");
    if (current.length !== body.items.length || current.some((row) => !ids.includes(row.id))) {
      throw new HttpError(409, "SAFETY_SECTION_ORDER_CHANGED", "The section list changed in another session. Reload before saving its order.");
    }
    const versionById = new Map(current.map((row) => [row.id, row.version]));
    for (const item of body.items) {
      if (versionById.get(item.id) !== item.expectedVersion) throw new HttpError(409, "SAFETY_SECTION_CHANGED", "A section changed in another session. Reload before saving its order.");
      const [updated] = await tx.update(safetyGuideSections).set({ sortOrder: item.sortOrder, version: item.expectedVersion + 1, updatedAt: new Date() })
        .where(and(eq(safetyGuideSections.id, item.id), eq(safetyGuideSections.revisionId, revision.id), eq(safetyGuideSections.version, item.expectedVersion))).returning({ id: safetyGuideSections.id });
      if (!updated) throw new HttpError(409, "SAFETY_SECTION_CHANGED", "A section changed in another session. Reload before saving its order.");
    }
    await tx.update(safetyGuideRevisions).set({ version: sql`${safetyGuideRevisions.version} + 1`, updatedAt: new Date() }).where(eq(safetyGuideRevisions.id, revision.id));
    await tx.update(safetyGuideState).set({ version: state.version + 1, updatedBy: admin.clerkUserId, updatedAt: new Date() }).where(eq(safetyGuideState.id, "primary"));
    await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "safety_guide.sections_reordered", targetId: revision.id });
    return tx.select().from(safetyGuideSections).where(eq(safetyGuideSections.revisionId, revision.id))
      .orderBy(asc(safetyGuideSections.sortOrder), asc(safetyGuideSections.createdAt));
  });
  const dto = await adminSafetyGuideDraft(database);
  res.json(ReorderAdminSafetyGuideSectionsResponse.parse({ items: dto.sections.sort((a, b) => a.sortOrder - b.sortOrder) }));
});

router.patch("/admin/safety-guide/draft/sections/:sectionId", async (req, res) => {
  const admin = await requireAdmin(req, database);
  const sectionId = parseId(req.params.sectionId, UpdateAdminSafetyGuideSectionParams.shape.sectionId);
  const body = valid(UpdateAdminSafetyGuideSectionBody, req.body, "INVALID_SAFETY_SECTION", "Review the section details and reload if another Admin changed it.");
  const [old] = await database.select().from(safetyGuideSections).where(eq(safetyGuideSections.id, sectionId)).limit(1);
  if (!old) throw new HttpError(404, "SAFETY_SECTION_NOT_FOUND", "This safety section no longer exists.");
  const input = await confirmSectionMedia(body, old);
  const [updated] = await database.transaction(async (tx) => {
    const [state] = await tx.select().from(safetyGuideState).where(eq(safetyGuideState.id, "primary")).for("update").limit(1);
    if (state?.draftRevisionId !== old.revisionId) throw new HttpError(404, "SAFETY_SECTION_NOT_FOUND", "This section is not part of the current draft.");
    const [saved] = await tx.update(safetyGuideSections).set({
      heading: input.heading, body: input.body, iconKey: input.iconKey, iconPath: input.iconPath,
      imagePath: input.imagePath, imageAlt: input.imageAlt, active: input.active, sortOrder: input.sortOrder,
      version: body.expectedVersion + 1, updatedAt: new Date(),
    }).where(and(eq(safetyGuideSections.id, sectionId), eq(safetyGuideSections.revisionId, old.revisionId), eq(safetyGuideSections.version, body.expectedVersion))).returning();
    if (!saved) throw new HttpError(409, "SAFETY_SECTION_CHANGED", "This section changed in another session. Reload before saving.");
    const [revision] = await tx.select().from(safetyGuideRevisions).where(eq(safetyGuideRevisions.id, old.revisionId)).for("update").limit(1);
    if (revision) await tx.update(safetyGuideRevisions).set({ version: sql`${safetyGuideRevisions.version} + 1`, updatedAt: new Date() }).where(eq(safetyGuideRevisions.id, revision.id));
    await tx.update(safetyGuideState).set({ version: state.version + 1, updatedBy: admin.clerkUserId, updatedAt: new Date() }).where(eq(safetyGuideState.id, "primary"));
    await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "safety_guide.section_updated", targetId: saved.id });
    return [saved];
  });
  const dto = (await adminSafetyGuideDraft(database)).sections.find((item) => item.id === updated.id);
  if (!dto) throw new HttpError(500, "SAFETY_SECTION_UNAVAILABLE", "The updated safety section could not be read back.");
  res.json(UpdateAdminSafetyGuideSectionResponse.parse(dto));
});

router.delete("/admin/safety-guide/draft/sections/:sectionId", async (req, res) => {
  const admin = await requireAdmin(req, database);
  const sectionId = parseId(req.params.sectionId, UpdateAdminSafetyGuideSectionParams.shape.sectionId);
  await database.transaction(async (tx) => {
    const [state] = await tx.select().from(safetyGuideState).where(eq(safetyGuideState.id, "primary")).for("update").limit(1);
    const [deleted] = await tx.delete(safetyGuideSections).where(and(
      eq(safetyGuideSections.id, sectionId),
      state?.draftRevisionId ? eq(safetyGuideSections.revisionId, state.draftRevisionId) : undefined,
    )).returning();
    if (!deleted) throw new HttpError(404, "SAFETY_SECTION_NOT_FOUND", "This safety section no longer exists in the draft.");
    if (state?.draftRevisionId) {
      await tx.update(safetyGuideRevisions).set({ version: sql`${safetyGuideRevisions.version} + 1`, updatedAt: new Date() })
        .where(eq(safetyGuideRevisions.id, state.draftRevisionId));
      await tx.update(safetyGuideState).set({ version: state.version + 1, updatedBy: admin.clerkUserId, updatedAt: new Date() }).where(eq(safetyGuideState.id, "primary"));
    }
    await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "safety_guide.section_deleted", targetId: deleted.id });
  });
  res.json(DeleteAdminSafetyGuideSectionResponse.parse({ deleted: true }));
});

router.post("/admin/safety-guide/draft/warnings", async (req, res) => {
  const admin = await requireAdmin(req, database);
  const body = valid(CreateAdminSafetyGuideWarningBody, req.body, "INVALID_SAFETY_WARNING", "Review the warning title, message, severity and display order.");
  const revision = await requireDraftRevision(database);
  const [created] = await database.transaction(async (tx) => {
    const [state] = await tx.select().from(safetyGuideState).where(eq(safetyGuideState.id, "primary")).for("update").limit(1);
    if (state?.draftRevisionId !== revision.id) throw new HttpError(409, "SAFETY_GUIDE_DRAFT_CHANGED", "The guide changed while you edited it. Reload and try again.");
    const [row] = await tx.insert(safetyGuideWarnings).values({
      revisionId: revision.id, title: body.title.trim(), body: body.body.trim(), severity: body.severity,
      active: body.active, sortOrder: body.sortOrder,
    }).returning();
    await tx.update(safetyGuideRevisions).set({ version: sql`${safetyGuideRevisions.version} + 1`, updatedAt: new Date() }).where(eq(safetyGuideRevisions.id, revision.id));
    await tx.update(safetyGuideState).set({ version: state.version + 1, updatedBy: admin.clerkUserId, updatedAt: new Date() }).where(eq(safetyGuideState.id, "primary"));
    await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "safety_guide.warning_created", targetId: row.id });
    return [row];
  });
  const dto = await adminSafetyGuideDraft(database);
  res.status(201).json(CreateAdminSafetyGuideWarningResponse.parse(dto.warnings.find((item) => item.id === created.id)));
});

router.put("/admin/safety-guide/draft/warnings/order", async (req, res) => {
  const admin = await requireAdmin(req, database);
  const body = valid(ReorderAdminSafetyGuideWarningsBody, req.body, "INVALID_SAFETY_WARNING_ORDER", "Reload and submit the complete warning order.");
  const revision = await requireDraftRevision(database);
  const ids = body.items.map((item) => item.id);
  if (new Set(ids).size !== ids.length) throw new HttpError(400, "INVALID_SAFETY_WARNING_ORDER", "Each warning must appear once in the order.");
  await database.transaction(async (tx) => {
    const [state] = await tx.select().from(safetyGuideState).where(eq(safetyGuideState.id, "primary")).for("update").limit(1);
    if (state?.draftRevisionId !== revision.id) throw new HttpError(409, "SAFETY_GUIDE_DRAFT_CHANGED", "The guide changed. Reload before reordering.");
    const current = await tx.select().from(safetyGuideWarnings).where(eq(safetyGuideWarnings.revisionId, revision.id)).for("update");
    if (current.length !== body.items.length || current.some((row) => !ids.includes(row.id))) {
      throw new HttpError(409, "SAFETY_WARNING_ORDER_CHANGED", "The warning list changed in another session. Reload before saving its order.");
    }
    const versions = new Map(current.map((row) => [row.id, row.version]));
    for (const item of body.items) {
      if (versions.get(item.id) !== item.expectedVersion) throw new HttpError(409, "SAFETY_WARNING_CHANGED", "A warning changed in another session. Reload before reordering.");
      const [saved] = await tx.update(safetyGuideWarnings).set({ sortOrder: item.sortOrder, version: item.expectedVersion + 1, updatedAt: new Date() })
        .where(and(eq(safetyGuideWarnings.id, item.id), eq(safetyGuideWarnings.revisionId, revision.id), eq(safetyGuideWarnings.version, item.expectedVersion))).returning({ id: safetyGuideWarnings.id });
      if (!saved) throw new HttpError(409, "SAFETY_WARNING_CHANGED", "A warning changed in another session. Reload before reordering.");
    }
    await tx.update(safetyGuideRevisions).set({ version: sql`${safetyGuideRevisions.version} + 1`, updatedAt: new Date() }).where(eq(safetyGuideRevisions.id, revision.id));
    await tx.update(safetyGuideState).set({ version: state.version + 1, updatedBy: admin.clerkUserId, updatedAt: new Date() }).where(eq(safetyGuideState.id, "primary"));
    await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "safety_guide.warnings_reordered", targetId: revision.id });
  });
  const dto = await adminSafetyGuideDraft(database);
  res.json(ReorderAdminSafetyGuideWarningsResponse.parse({ items: dto.warnings.sort((a, b) => a.sortOrder - b.sortOrder) }));
});

router.patch("/admin/safety-guide/draft/warnings/:warningId", async (req, res) => {
  const admin = await requireAdmin(req, database);
  const warningId = parseId(req.params.warningId, UpdateAdminSafetyGuideWarningParams.shape.warningId);
  const body = valid(UpdateAdminSafetyGuideWarningBody, req.body, "INVALID_SAFETY_WARNING", "Review the warning fields and reload if another Admin changed it.");
  const [old] = await database.select().from(safetyGuideWarnings).where(eq(safetyGuideWarnings.id, warningId)).limit(1);
  if (!old) throw new HttpError(404, "SAFETY_WARNING_NOT_FOUND", "This safety warning no longer exists.");
  const [saved] = await database.transaction(async (tx) => {
    const [state] = await tx.select().from(safetyGuideState).where(eq(safetyGuideState.id, "primary")).for("update").limit(1);
    if (state?.draftRevisionId !== old.revisionId) throw new HttpError(404, "SAFETY_WARNING_NOT_FOUND", "This warning is not part of the current draft.");
    const [updated] = await tx.update(safetyGuideWarnings).set({
      title: body.title.trim(), body: body.body.trim(), severity: body.severity,
      active: body.active, sortOrder: body.sortOrder, version: body.expectedVersion + 1, updatedAt: new Date(),
    }).where(and(eq(safetyGuideWarnings.id, warningId), eq(safetyGuideWarnings.revisionId, old.revisionId), eq(safetyGuideWarnings.version, body.expectedVersion))).returning();
    if (!updated) throw new HttpError(409, "SAFETY_WARNING_CHANGED", "This warning changed in another session. Reload before saving.");
    const [revision] = await tx.select().from(safetyGuideRevisions).where(eq(safetyGuideRevisions.id, old.revisionId)).for("update").limit(1);
    if (revision) await tx.update(safetyGuideRevisions).set({ version: sql`${safetyGuideRevisions.version} + 1`, updatedAt: new Date() }).where(eq(safetyGuideRevisions.id, revision.id));
    await tx.update(safetyGuideState).set({ version: state.version + 1, updatedBy: admin.clerkUserId, updatedAt: new Date() }).where(eq(safetyGuideState.id, "primary"));
    await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "safety_guide.warning_updated", targetId: updated.id });
    return [updated];
  });
  const dto = await adminSafetyGuideDraft(database);
  res.json(UpdateAdminSafetyGuideWarningResponse.parse(dto.warnings.find((item) => item.id === saved.id)));
});

router.delete("/admin/safety-guide/draft/warnings/:warningId", async (req, res) => {
  const admin = await requireAdmin(req, database);
  const warningId = parseId(req.params.warningId, DeleteAdminSafetyGuideWarningParams.shape.warningId);
  await database.transaction(async (tx) => {
    const [state] = await tx.select().from(safetyGuideState).where(eq(safetyGuideState.id, "primary")).for("update").limit(1);
    const [deleted] = await tx.delete(safetyGuideWarnings).where(and(
      eq(safetyGuideWarnings.id, warningId),
      state?.draftRevisionId ? eq(safetyGuideWarnings.revisionId, state.draftRevisionId) : undefined,
    )).returning();
    if (!deleted) throw new HttpError(404, "SAFETY_WARNING_NOT_FOUND", "This safety warning no longer exists in the draft.");
    if (state?.draftRevisionId) {
      await tx.update(safetyGuideRevisions).set({ version: sql`${safetyGuideRevisions.version} + 1`, updatedAt: new Date() }).where(eq(safetyGuideRevisions.id, state.draftRevisionId));
      await tx.update(safetyGuideState).set({ version: state.version + 1, updatedBy: admin.clerkUserId, updatedAt: new Date() }).where(eq(safetyGuideState.id, "primary"));
    }
    await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "safety_guide.warning_deleted", targetId: deleted.id });
  });
  res.json(DeleteAdminSafetyGuideWarningResponse.parse({ deleted: true }));
});

router.put("/admin/safety-guide/draft/faqs", async (req, res) => {
  const admin = await requireAdmin(req, database);
  const body = valid(SetAdminSafetyGuideFaqsBody, req.body, "INVALID_SAFETY_FAQ_ORDER", "Choose existing FAQ records once each and submit their display order.");
  const ids = body.items.map((item) => item.faqId);
  if (new Set(ids).size !== ids.length) throw new HttpError(400, "INVALID_SAFETY_FAQ_ORDER", "Each shared FAQ can appear only once.");
  const revision = await requireDraftRevision(database);
  const [faqRows, state] = await Promise.all([
    ids.length ? database.select({ id: publicFaqs.id }).from(publicFaqs).where(inArray(publicFaqs.id, ids)) : Promise.resolve([]),
    requireSafetyGuideState(database),
  ]);
  if (faqRows.length !== ids.length) throw new HttpError(404, "SAFETY_FAQ_NOT_FOUND", "One of the selected FAQ records no longer exists. Reload FAQ Management.");
  const rows = await database.transaction(async (tx) => {
    const [lockedState] = await tx.select().from(safetyGuideState).where(eq(safetyGuideState.id, "primary")).for("update").limit(1);
    if (lockedState?.draftRevisionId !== revision.id || lockedState.version !== state.version) {
      throw new HttpError(409, "SAFETY_GUIDE_DRAFT_CHANGED", "The guide changed. Reload before updating its FAQ list.");
    }
    await tx.delete(safetyGuideFaqs).where(eq(safetyGuideFaqs.revisionId, revision.id));
    if (body.items.length) await tx.insert(safetyGuideFaqs).values(body.items.map((item) => ({
      revisionId: revision.id, faqId: item.faqId, sortOrder: item.sortOrder,
    })));
    await tx.update(safetyGuideRevisions).set({ version: sql`${safetyGuideRevisions.version} + 1`, updatedAt: new Date() }).where(eq(safetyGuideRevisions.id, revision.id));
    await tx.update(safetyGuideState).set({ version: state.version + 1, updatedBy: admin.clerkUserId, updatedAt: new Date() }).where(eq(safetyGuideState.id, "primary"));
    await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "safety_guide.faqs_updated", targetId: revision.id });
    return body.items.length
      ? tx.select({ faq: publicFaqs, linkOrder: safetyGuideFaqs.sortOrder }).from(safetyGuideFaqs)
        .innerJoin(publicFaqs, eq(safetyGuideFaqs.faqId, publicFaqs.id))
        .where(eq(safetyGuideFaqs.revisionId, revision.id))
        .orderBy(asc(safetyGuideFaqs.sortOrder))
      : [];
  });
  res.json(SetAdminSafetyGuideFaqsResponse.parse({ items: rows.map(({ faq, linkOrder }) => ({
    id: faq.id, question: faq.question, answer: faq.answer, category: faq.category,
    active: faq.active, sortOrder: linkOrder, version: faq.version,
  })) }));
});

router.post("/admin/safety-guide/media-upload", async (req, res) => {
  await requireAdmin(req, database);
  const body = valid(RequestAdminSafetyGuideMediaUploadBody, req.body, "INVALID_SAFETY_MEDIA_UPLOAD", "Choose a PNG, JPG or WebP image no larger than 5 MB.");
  if (!isValidProjectImageMetadata(body.contentType, body.size)) throw new HttpError(400, "INVALID_SAFETY_MEDIA_UPLOAD", "Choose a PNG, JPG or WebP image no larger than 5 MB.");
  const upload = await requestSafetyGuideMediaUpload();
  res.json(RequestAdminSafetyGuideMediaUploadResponse.parse(upload));
});

router.post("/admin/safety-guide/publish", async (req, res) => {
  const admin = await requireAdmin(req, database);
  const body = valid(PublishAdminSafetyGuideBody, req.body, "INVALID_SAFETY_GUIDE_PUBLISH", "Reload the current draft before publishing.");
  await database.transaction(async (tx) => {
    const [state] = await tx.select().from(safetyGuideState).where(eq(safetyGuideState.id, "primary")).for("update").limit(1);
    if (!state?.draftRevisionId) throw new HttpError(409, "SAFETY_GUIDE_DRAFT_UNAVAILABLE", "Create a guide draft before publishing.");
    const [draft] = await tx.select().from(safetyGuideRevisions).where(eq(safetyGuideRevisions.id, state.draftRevisionId)).for("update").limit(1);
    if (!draft || draft.status !== "draft" || draft.version !== body.expectedVersion) {
      throw new HttpError(409, "SAFETY_GUIDE_DRAFT_CHANGED", "The guide draft changed. Reload and preview it before publishing.");
    }
    const [activeSections, activeFaqs] = await Promise.all([
      tx.select({ id: safetyGuideSections.id }).from(safetyGuideSections)
        .where(and(eq(safetyGuideSections.revisionId, draft.id), eq(safetyGuideSections.active, true))),
      tx.select({ faqId: safetyGuideFaqs.faqId }).from(safetyGuideFaqs)
        .innerJoin(publicFaqs, eq(safetyGuideFaqs.faqId, publicFaqs.id))
        .where(and(eq(safetyGuideFaqs.revisionId, draft.id), eq(publicFaqs.active, true))),
    ]);
    if (!activeSections.length || !activeFaqs.length) {
      throw new HttpError(409, "SAFETY_GUIDE_INCOMPLETE", "Publish requires at least one active guide section and one active shared safety FAQ.");
    }
    if (state.publishedRevisionId) {
      await tx.update(safetyGuideRevisions).set({ status: "archived", updatedAt: new Date() })
        .where(eq(safetyGuideRevisions.id, state.publishedRevisionId));
    }
    await tx.update(safetyGuideRevisions).set({ status: "published", publishedAt: new Date(), version: draft.version + 1, updatedAt: new Date() })
      .where(eq(safetyGuideRevisions.id, draft.id));
    const nextDraft = await cloneGuideRevision(tx, { ...draft, status: "published" }, admin.clerkUserId);
    await tx.update(safetyGuideState).set({
      draftRevisionId: nextDraft.id,
      publishedRevisionId: draft.id,
      version: state.version + 1,
      updatedBy: admin.clerkUserId,
      updatedAt: new Date(),
    }).where(eq(safetyGuideState.id, "primary"));
    await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "safety_guide.published", targetId: draft.id });
  });
  res.json(PublishAdminSafetyGuideResponse.parse(await adminSafetyGuideDraft(database)));
});

router.post("/admin/safety-guide/unpublish", async (req, res) => {
  const admin = await requireAdmin(req, database);
  const body = valid(UnpublishAdminSafetyGuideBody, req.body, "INVALID_SAFETY_GUIDE_UNPUBLISH", "Reload the current draft before unpublishing.");
  await database.transaction(async (tx) => {
    const [state] = await tx.select().from(safetyGuideState).where(eq(safetyGuideState.id, "primary")).for("update").limit(1);
    if (!state?.draftRevisionId) throw new HttpError(409, "SAFETY_GUIDE_DRAFT_UNAVAILABLE", "The current safety guide draft is unavailable.");
    const [draft] = await tx.select().from(safetyGuideRevisions).where(eq(safetyGuideRevisions.id, state.draftRevisionId)).limit(1);
    if (!draft || draft.version !== body.expectedVersion) throw new HttpError(409, "SAFETY_GUIDE_DRAFT_CHANGED", "The guide draft changed. Reload before unpublishing.");
    if (!state.publishedRevisionId) throw new HttpError(409, "SAFETY_GUIDE_NOT_PUBLISHED", "The safety guide is already unpublished.");
    await tx.update(safetyGuideRevisions).set({ status: "archived", updatedAt: new Date() })
      .where(eq(safetyGuideRevisions.id, state.publishedRevisionId));
    await tx.update(safetyGuideState).set({
      publishedRevisionId: null, version: state.version + 1, updatedBy: admin.clerkUserId, updatedAt: new Date(),
    }).where(eq(safetyGuideState.id, "primary"));
    await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "safety_guide.unpublished", targetId: state.publishedRevisionId });
  });
  res.json(UnpublishAdminSafetyGuideResponse.parse(await adminSafetyGuideDraft(database)));
});

return router;
}

const router = createSafetyGuideRouter();
export default router;
