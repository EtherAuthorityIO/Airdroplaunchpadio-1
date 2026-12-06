import { and, asc, desc, eq, isNotNull } from "drizzle-orm";
import {
  type AdminSafetyReport as AdminReportDto,
  type AdminSafetyReportList as AdminReportListDto,
  type AdminSafetyReportSummary as AdminReportSummaryDto,
  type AdminSafetyReportNote as AdminNoteDto,
} from "@workspace/api-zod";
import {
  appUsers,
  db,
  safetyReportNotes,
  safetyReportUploads,
  safetyReports,
} from "@workspace/db";
import { HttpError } from "../middlewares/errors";

type Database = typeof db;

function reportSummary(
  row: typeof safetyReports.$inferSelect,
  reporterEmail: string | null,
  hasEvidence: boolean,
): AdminReportSummaryDto {
  return {
    id: row.id,
    reference: row.reference,
    category: row.category as AdminReportSummaryDto["category"],
    name: row.name,
    suspiciousUrl: row.suspiciousUrl,
    status: row.status as AdminReportSummaryDto["status"],
    reporterEmail,
    hasEvidence,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function listAdminSafetyReports(database: Database = db, status?: string): Promise<AdminReportListDto> {
  const filter = status
    ? and(eq(safetyReports.status, status as typeof safetyReports.$inferSelect.status))
    : undefined;
  const [rows, evidenceRows] = await Promise.all([
    database.select({ report: safetyReports, reporterEmail: appUsers.email })
      .from(safetyReports)
      .innerJoin(appUsers, eq(safetyReports.reporterUserId, appUsers.clerkUserId))
      .where(filter)
      .orderBy(desc(safetyReports.createdAt)),
    database.select({ reportId: safetyReportUploads.reportId })
      .from(safetyReportUploads)
      .where(isNotNull(safetyReportUploads.finalObjectPath)),
  ]);
  const hasEvidence = new Set(evidenceRows.map((row) => row.reportId).filter((id): id is string => id !== null));
  return {
    items: rows.map(({ report, reporterEmail }) => reportSummary(report, reporterEmail, hasEvidence.has(report.id))),
    total: rows.length,
  };
}

export async function adminSafetyReport(reportId: string, database: Database = db): Promise<AdminReportDto> {
  const [row] = await database.select({
    report: safetyReports,
    reporterEmail: appUsers.email,
  }).from(safetyReports)
    .innerJoin(appUsers, eq(safetyReports.reporterUserId, appUsers.clerkUserId))
    .where(eq(safetyReports.id, reportId))
    .limit(1);
  if (!row) throw new HttpError(404, "SAFETY_REPORT_NOT_FOUND", "This safety report no longer exists.");

  const [[upload], notes] = await Promise.all([
    database.select().from(safetyReportUploads)
      .where(and(eq(safetyReportUploads.reportId, reportId), isNotNull(safetyReportUploads.finalObjectPath)))
      .limit(1),
    database.select({
      note: safetyReportNotes,
      authorEmail: appUsers.email,
    }).from(safetyReportNotes)
      .innerJoin(appUsers, eq(safetyReportNotes.authorUserId, appUsers.clerkUserId))
      .where(eq(safetyReportNotes.reportId, reportId))
      .orderBy(asc(safetyReportNotes.createdAt)),
  ]);
  const noteItems: AdminNoteDto[] = notes.map(({ note, authorEmail }) => ({
    id: note.id,
    body: note.body,
    authorEmail,
    createdAt: note.createdAt,
  }));
  return {
    ...reportSummary(row.report, row.reporterEmail, !!upload?.finalObjectPath),
    description: row.report.description,
    evidence: upload?.finalObjectPath ? {
      uploadId: upload.id,
      contentType: "image/webp",
      size: upload.finalSize ?? 1,
      uploadedAt: upload.attachedAt ?? upload.createdAt,
    } : null,
    notes: noteItems,
  };
}

export async function findReportEvidence(reportId: string, uploadId: string, database: Database = db) {
  const [upload] = await database.select({
    id: safetyReportUploads.id,
    reporterUserId: safetyReportUploads.reporterUserId,
    objectPath: safetyReportUploads.objectPath,
    finalObjectPath: safetyReportUploads.finalObjectPath,
    finalContentType: safetyReportUploads.finalContentType,
    reportId: safetyReportUploads.reportId,
  }).from(safetyReportUploads)
    .where(and(
      eq(safetyReportUploads.id, uploadId),
      eq(safetyReportUploads.reportId, reportId),
      isNotNull(safetyReportUploads.finalObjectPath),
    ))
    .limit(1);
  return upload ?? null;
}

