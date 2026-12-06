import { asc, eq } from "drizzle-orm";
import {
  type SafetyGuideRevision,
  type SafetyGuideSection as GuideSectionRow,
  type SafetyGuideWarning as GuideWarningRow,
  db,
  publicFaqs,
  safetyGuideFaqs as safetyGuideFaqLinks,
  safetyGuideRevisions,
  safetyGuideSections,
  safetyGuideState,
  safetyGuideWarnings,
} from "@workspace/db";
import {
  type AdminSafetyGuideDraft as AdminDraftDto,
  type AdminSafetyGuideSection as AdminSectionDto,
  type SafetyGuideFaq as FaqDto,
  type SafetyGuidePage as PublicPageDto,
  type SafetyGuideSection as SectionDto,
  type SafetyGuideWarning as WarningDto,
} from "@workspace/api-zod";
import { createProjectAssetReadUrl } from "./project-asset-storage";
import { SAFETY_GUIDE_ASSET_SCOPE } from "./safety-guide-storage";
import { HttpError } from "../middlewares/errors";

type Database = typeof db;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export async function requireSafetyGuideState(database: Database = db, tx?: Transaction) {
  const query = tx ?? database;
  const [state] = await query.select().from(safetyGuideState).where(eq(safetyGuideState.id, "primary")).limit(1);
  if (!state) throw new HttpError(503, "SAFETY_GUIDE_UNAVAILABLE", "Safety Guide content is not initialized.");
  return state;
}

export async function requireDraftRevision(database: Database = db, tx?: Transaction): Promise<SafetyGuideRevision> {
  const state = await requireSafetyGuideState(database, tx);
  if (!state.draftRevisionId) throw new HttpError(503, "SAFETY_GUIDE_DRAFT_UNAVAILABLE", "The editable safety guide draft is unavailable.");
  const query = tx ?? database;
  const [revision] = await query.select().from(safetyGuideRevisions)
    .where(eq(safetyGuideRevisions.id, state.draftRevisionId)).limit(1);
  if (!revision || revision.status !== "draft") {
    throw new HttpError(409, "SAFETY_GUIDE_DRAFT_CHANGED", "The guide draft changed. Reload the Admin page and try again.");
  }
  return revision;
}

async function sectionDto(row: GuideSectionRow, admin: boolean): Promise<SectionDto | AdminSectionDto> {
  const readLifetime = admin ? 30 * 60 : 24 * 60 * 60;
  const [iconUrl, imageUrl] = await Promise.all([
    row.iconPath ? createProjectAssetReadUrl(row.iconPath, SAFETY_GUIDE_ASSET_SCOPE, readLifetime) : null,
    row.imagePath ? createProjectAssetReadUrl(row.imagePath, SAFETY_GUIDE_ASSET_SCOPE, readLifetime) : null,
  ]);
  const shared = {
    id: row.id,
    heading: row.heading,
    body: row.body,
    iconKey: row.iconKey,
    iconUrl,
    imageUrl,
    imageAlt: row.imageAlt,
    active: row.active,
    sortOrder: row.sortOrder,
    version: row.version,
  };
  return admin ? { ...shared, iconPath: row.iconPath, imagePath: row.imagePath } : shared;
}

function warningDto(row: GuideWarningRow): WarningDto {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    severity: row.severity as WarningDto["severity"],
    active: row.active,
    sortOrder: row.sortOrder,
    version: row.version,
  };
}

export async function readSafetyGuideFaqs(database: Database, revisionId: string, includeInactive: boolean): Promise<FaqDto[]> {
  const rows = await database.select({
    faq: publicFaqs,
    linkOrder: safetyGuideFaqLinks.sortOrder,
  }).from(safetyGuideFaqLinks)
    .innerJoin(publicFaqs, eq(safetyGuideFaqLinks.faqId, publicFaqs.id))
    .where(eq(safetyGuideFaqLinks.revisionId, revisionId))
    .orderBy(asc(safetyGuideFaqLinks.sortOrder), asc(publicFaqs.question));
  return rows.filter(({ faq }) => includeInactive || faq.active).map(({ faq, linkOrder }) => ({
    id: faq.id,
    question: faq.question,
    answer: faq.answer,
    category: faq.category,
    active: faq.active,
    sortOrder: linkOrder,
    version: faq.version,
  }));
}

export async function adminSafetyGuideDraft(database: Database = db): Promise<AdminDraftDto> {
  const state = await requireSafetyGuideState(database);
  if (!state.draftRevisionId) throw new HttpError(503, "SAFETY_GUIDE_DRAFT_UNAVAILABLE", "The editable safety guide draft is unavailable.");
  const [revision] = await database.select().from(safetyGuideRevisions)
    .where(eq(safetyGuideRevisions.id, state.draftRevisionId)).limit(1);
  if (!revision || revision.status !== "draft") {
    throw new HttpError(409, "SAFETY_GUIDE_DRAFT_CHANGED", "The guide draft changed. Reload the Admin page and try again.");
  }
  const [published] = state.publishedRevisionId
    ? await database.select({ publishedAt: safetyGuideRevisions.publishedAt }).from(safetyGuideRevisions)
      .where(eq(safetyGuideRevisions.id, state.publishedRevisionId)).limit(1)
    : [undefined];
  const [sectionRows, warningRows, faqs] = await Promise.all([
    database.select().from(safetyGuideSections).where(eq(safetyGuideSections.revisionId, revision.id))
      .orderBy(asc(safetyGuideSections.sortOrder), asc(safetyGuideSections.createdAt)),
    database.select().from(safetyGuideWarnings).where(eq(safetyGuideWarnings.revisionId, revision.id))
      .orderBy(asc(safetyGuideWarnings.sortOrder), asc(safetyGuideWarnings.createdAt)),
    readSafetyGuideFaqs(database, revision.id, true),
  ]);
  const sections = await Promise.all(sectionRows.map((row) => sectionDto(row, true)));
  return {
    title: revision.title,
    metaDescription: revision.metaDescription,
    draftVersion: revision.version,
    isPublished: !!state.publishedRevisionId,
    publishedAt: published?.publishedAt ?? null,
    sections: sections as AdminSectionDto[],
    warnings: warningRows.map(warningDto),
    faqs,
  };
}

export async function publicSafetyGuide(database: Database = db): Promise<PublicPageDto> {
  const state = await requireSafetyGuideState(database);
  if (!state.publishedRevisionId) {
    throw new HttpError(404, "SAFETY_GUIDE_UNPUBLISHED", "The safety guide is temporarily unavailable.");
  }
  const [revision] = await database.select().from(safetyGuideRevisions)
    .where(eq(safetyGuideRevisions.id, state.publishedRevisionId)).limit(1);
  if (!revision || revision.status !== "published") {
    throw new HttpError(404, "SAFETY_GUIDE_UNPUBLISHED", "The safety guide is temporarily unavailable.");
  }
  const [sectionRows, warningRows, faqs] = await Promise.all([
    database.select().from(safetyGuideSections)
      .where(eq(safetyGuideSections.revisionId, revision.id))
      .orderBy(asc(safetyGuideSections.sortOrder), asc(safetyGuideSections.createdAt)),
    database.select().from(safetyGuideWarnings)
      .where(eq(safetyGuideWarnings.revisionId, revision.id))
      .orderBy(asc(safetyGuideWarnings.sortOrder), asc(safetyGuideWarnings.createdAt)),
    readSafetyGuideFaqs(database, revision.id, false),
  ]);
  const sections = await Promise.all(sectionRows.filter((row) => row.active).map((row) => sectionDto(row, false)));
  return {
    title: revision.title,
    metaDescription: revision.metaDescription,
    isPublished: true,
    sections: sections as SectionDto[],
    warnings: warningRows.filter((row) => row.active).map(warningDto),
    faqs,
  };
}

export async function cloneGuideRevision(
  tx: Transaction,
  source: SafetyGuideRevision,
  createdBy: string | null,
): Promise<SafetyGuideRevision> {
  const [clone] = await tx.insert(safetyGuideRevisions).values({
    title: source.title,
    metaDescription: source.metaDescription,
    status: "draft",
    createdBy,
  }).returning();
  const [sections, warnings, faqs] = await Promise.all([
    tx.select().from(safetyGuideSections).where(eq(safetyGuideSections.revisionId, source.id)),
    tx.select().from(safetyGuideWarnings).where(eq(safetyGuideWarnings.revisionId, source.id)),
    tx.select().from(safetyGuideFaqLinks).where(eq(safetyGuideFaqLinks.revisionId, source.id)),
  ]);
  if (sections.length) await tx.insert(safetyGuideSections).values(sections.map((row) => ({
    revisionId: clone.id,
    heading: row.heading,
    body: row.body,
    iconKey: row.iconKey,
    iconPath: row.iconPath,
    imagePath: row.imagePath,
    imageAlt: row.imageAlt,
    active: row.active,
    sortOrder: row.sortOrder,
  })));
  if (warnings.length) await tx.insert(safetyGuideWarnings).values(warnings.map((row) => ({
    revisionId: clone.id,
    title: row.title,
    body: row.body,
    severity: row.severity,
    active: row.active,
    sortOrder: row.sortOrder,
  })));
  if (faqs.length) await tx.insert(safetyGuideFaqLinks).values(faqs.map((row) => ({
    revisionId: clone.id,
    faqId: row.faqId,
    sortOrder: row.sortOrder,
  })));
  return clone;
}

