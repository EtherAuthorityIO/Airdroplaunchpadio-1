import { createHash, randomBytes } from "node:crypto";
import { Readable } from "node:stream";
import { and, count, eq, gte, gt, isNotNull, isNull, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  AddAdminSafetyReportNoteBody,
  AddAdminSafetyReportNoteParams,
  AddAdminSafetyReportNoteResponse,
  DeleteAdminSafetyReportBody,
  DeleteAdminSafetyReportParams,
  DeleteAdminSafetyReportResponse,
  GetAdminSafetyReportParams,
  GetAdminSafetyReportResponse,
  GetAdminSafetyReportEvidenceParams,
  ListAdminSafetyReportsQueryParams,
  ListAdminSafetyReportsResponse,
  RequestSafetyReportEvidenceUploadBody,
  RequestSafetyReportEvidenceUploadResponse,
  SubmitSafetyReportBody,
  SubmitSafetyReportResponse,
  UpdateAdminSafetyReportStatusBody,
  UpdateAdminSafetyReportStatusParams,
  UpdateAdminSafetyReportStatusResponse,
} from "@workspace/api-zod";
import {
  adminActivity,
  appUsers,
  db,
  safetyReportEvents,
  safetyReportNotes,
  safetyReportUploads,
  safetyReports,
} from "@workspace/db";
import { requireAccount, requireAdmin } from "../lib/authz";
import { isValidProjectImageMetadata, createProjectAssetReadUrl, createProjectAssetUpload } from "../lib/project-asset-storage";
import { confirmSafetyReportEvidence, deleteSafetyReportAsset, safetyReportAssetScope } from "../lib/safety-report-storage";
import { adminSafetyReport, findReportEvidence, listAdminSafetyReports } from "../lib/safety-report-service";
import { HttpError } from "../middlewares/errors";
import { logger } from "../lib/logger";

const REPORT_RATE_LIMIT_PER_HOUR = 5;
const PENDING_UPLOAD_LIMIT = 5;

function valid<T>(schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } }, value: unknown, code: string, message: string): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new HttpError(400, code, message);
  return parsed.data;
}

function parsedId(value: unknown, schema: { shape: Record<string, { safeParse(value: unknown): { success: true; data: string } | { success: false } }> }, key: string, label: string): string {
  const field = schema.shape[key]?.safeParse(value);
  if (!field?.success) throw new HttpError(400, `INVALID_${label.toUpperCase()}_ID`, `This ${label} identifier is invalid.`);
  return field.data;
}

function safeSuspiciousUrl(value: string | null): string | null {
  if (!value?.trim()) return null;
  try {
    const parsed = new URL(value.trim());
    if (!["https:", "http:"].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) {
      throw new Error("Unsupported URL");
    }
    if (parsed.href.length > 2048) throw new Error("URL too long");
    // This value is stored and shown as text. The platform never fetches it.
    return parsed.href;
  } catch {
    throw new HttpError(400, "INVALID_SUSPICIOUS_URL", "Enter a complete HTTP or HTTPS link without embedded login details, or leave the URL blank.");
  }
}

function reportFingerprint(values: {
  category: string;
  name: string;
  url: string | null;
  description: string;
}): string {
  return createHash("sha256").update(JSON.stringify([
    values.category,
    values.name.trim().toLowerCase().replace(/\s+/g, " "),
    values.url,
    values.description.trim().toLowerCase().replace(/\s+/g, " "),
  ])).digest("hex");
}

function reportReference(now: Date): string {
  return `SAFE-${now.toISOString().slice(0, 10).replaceAll("-", "")}-${randomBytes(5).toString("hex").toUpperCase()}`;
}

async function cleanupUnusedUpload(uploadId: string | null, reporterUserId: string, database: typeof db): Promise<void> {
  if (!uploadId) return;
  const [upload] = await database.select().from(safetyReportUploads).where(and(
    eq(safetyReportUploads.id, uploadId),
    eq(safetyReportUploads.reporterUserId, reporterUserId),
    isNull(safetyReportUploads.reportId),
  )).limit(1);
  if (!upload) return;
  try {
    await deleteSafetyReportAsset(upload.objectPath, reporterUserId);
    await database.delete(safetyReportUploads).where(and(eq(safetyReportUploads.id, upload.id), isNull(safetyReportUploads.reportId)));
  } catch {
    logger.warn({ uploadId: upload.id }, "Unused safety evidence cleanup failed; scheduled cleanup will retry");
  }
}

export function createSafetyReportsRouter(database: typeof db = db): IRouter {
const router: IRouter = Router();
router.post("/safety-reports/uploads", async (req, res) => {
  const account = await requireAccount(req, database);
  const body = valid(RequestSafetyReportEvidenceUploadBody, req.body, "INVALID_SAFETY_UPLOAD", "Choose a PNG, JPG or WebP screenshot no larger than 5 MB.");
  if (!isValidProjectImageMetadata(body.contentType, body.size)) {
    throw new HttpError(400, "INVALID_SAFETY_UPLOAD", "Choose a PNG, JPG or WebP screenshot no larger than 5 MB.");
  }
  const cutoff = new Date(Date.now() - 60 * 60_000);
  const upload = await database.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`safety-upload:${account.clerkUserId}`}, 0))`);
    const pending = await tx.select({ id: safetyReportUploads.id }).from(safetyReportUploads)
      .where(and(eq(safetyReportUploads.reporterUserId, account.clerkUserId), isNull(safetyReportUploads.reportId), gte(safetyReportUploads.createdAt, cutoff)))
      .limit(PENDING_UPLOAD_LIMIT);
    if (pending.length >= PENDING_UPLOAD_LIMIT) {
      throw new HttpError(429, "SAFETY_UPLOAD_RATE_LIMIT", "Too many unfinished evidence uploads. Finish or remove an earlier upload, then retry.");
    }
    const storage = await createProjectAssetUpload(safetyReportAssetScope(account.clerkUserId));
    const [row] = await tx.insert(safetyReportUploads).values({
      reporterUserId: account.clerkUserId,
      objectPath: storage.objectPath,
      contentType: body.contentType,
      size: body.size,
    }).returning({ id: safetyReportUploads.id });
    return { id: row.id, uploadURL: storage.uploadURL };
  });
  res.setHeader("Cache-Control", "no-store");
  res.status(201).json(RequestSafetyReportEvidenceUploadResponse.parse({ uploadId: upload.id, uploadURL: upload.uploadURL }));
});

router.post("/safety-reports", async (req, res) => {
  const account = await requireAccount(req, database);
  const body = valid(SubmitSafetyReportBody, req.body, "INVALID_SAFETY_REPORT", "Review the report category, name, optional link and description.");
  const name = body.name.trim();
  const description = body.description.trim();
  if (!name || !description) throw new HttpError(400, "INVALID_SAFETY_REPORT", "Enter a project or account name and describe what looks suspicious.");
  const suspiciousUrl = safeSuspiciousUrl(body.suspiciousUrl);
  const fingerprint = reportFingerprint({ category: body.category, name, url: suspiciousUrl, description });
  const now = new Date();
  const confirmedEvidence: { value: { objectPath: string; size: number } | null } = { value: null };
  let result: {
    report: typeof safetyReports.$inferSelect;
    duplicate: boolean;
    evidenceUploadId: string | null;
  };
  try {
    result = await database.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`safety-report:${account.clerkUserId}`}, 0))`);
      const [sameRequest] = await tx.select().from(safetyReports).where(and(
        eq(safetyReports.reporterUserId, account.clerkUserId),
        eq(safetyReports.submissionKey, body.submissionKey),
      )).for("update").limit(1);
      if (sameRequest) {
        if (sameRequest.fingerprint !== fingerprint) {
          throw new HttpError(409, "SAFETY_SUBMISSION_KEY_REUSED", "This retry identifier belongs to a different report. Start a new report instead.");
        }
        return { report: sameRequest, duplicate: true, evidenceUploadId: null as string | null };
      }

      const duplicateCutoff = new Date(now.getTime() - 24 * 60 * 60_000);
      const [recentDuplicate] = await tx.select().from(safetyReports).where(and(
        eq(safetyReports.reporterUserId, account.clerkUserId),
        eq(safetyReports.fingerprint, fingerprint),
        gt(safetyReports.createdAt, duplicateCutoff),
      )).orderBy(sql`${safetyReports.createdAt} DESC`).limit(1).for("update");
      if (recentDuplicate) return { report: recentDuplicate, duplicate: true, evidenceUploadId: null as string | null };

      const rateCutoff = new Date(now.getTime() - 60 * 60_000);
      const [rate] = await tx.select({ total: count() }).from(safetyReports).where(and(
        eq(safetyReports.reporterUserId, account.clerkUserId),
        gte(safetyReports.createdAt, rateCutoff),
      ));
      if (rate.total >= REPORT_RATE_LIMIT_PER_HOUR) {
        throw new HttpError(429, "SAFETY_REPORT_RATE_LIMIT", "You have reached the limit of five reports per hour. Save your notes and try again later.");
      }

      let upload: typeof safetyReportUploads.$inferSelect | undefined;
      if (body.uploadId) {
        const [row] = await tx.select().from(safetyReportUploads).where(and(
          eq(safetyReportUploads.id, body.uploadId),
          eq(safetyReportUploads.reporterUserId, account.clerkUserId),
          isNull(safetyReportUploads.reportId),
          gte(safetyReportUploads.createdAt, new Date(now.getTime() - 30 * 60_000)),
        )).for("update").limit(1);
        if (!row) throw new HttpError(400, "SAFETY_UPLOAD_NOT_AVAILABLE", "The screenshot upload expired or is not available to this account. Upload it again.");
        if (!isValidProjectImageMetadata(row.contentType, row.size)) {
          throw new HttpError(400, "INVALID_SAFETY_EVIDENCE", "The selected screenshot is not a supported image or exceeds 5 MB.");
        }
        confirmedEvidence.value = await confirmSafetyReportEvidence(row.objectPath, account.clerkUserId);
        upload = row;
      }

      const [report] = await tx.insert(safetyReports).values({
        reference: reportReference(now),
        reporterUserId: account.clerkUserId,
        category: body.category,
        name,
        suspiciousUrl,
        description,
        status: "submitted",
        submissionKey: body.submissionKey,
        fingerprint,
        createdAt: now,
        updatedAt: now,
      }).returning();
      if (upload && confirmedEvidence.value) {
        await tx.update(safetyReportUploads).set({
          reportId: report.id,
          finalObjectPath: confirmedEvidence.value.objectPath,
          finalContentType: "image/webp",
          finalSize: confirmedEvidence.value.size,
          attachedAt: now,
        }).where(and(eq(safetyReportUploads.id, upload.id), isNull(safetyReportUploads.reportId)));
      }
      await tx.insert(safetyReportEvents).values({
        reportId: report.id,
        actorUserId: account.clerkUserId,
        action: "submitted",
        toStatus: "submitted",
        createdAt: now,
      });
      return { report, duplicate: false, evidenceUploadId: upload?.id ?? null };
    });
  } catch (error) {
    if (confirmedEvidence.value) {
      await deleteSafetyReportAsset(confirmedEvidence.value.objectPath, account.clerkUserId).catch(() => undefined);
    }
    throw error;
  }

  if (result.duplicate) {
    await cleanupUnusedUpload(body.uploadId, account.clerkUserId, database);
  } else if (result.evidenceUploadId) {
    const [upload] = await database.select().from(safetyReportUploads).where(eq(safetyReportUploads.id, result.evidenceUploadId)).limit(1);
    if (upload?.finalObjectPath && upload.objectPath !== upload.finalObjectPath) {
      try {
        await deleteSafetyReportAsset(upload.objectPath, account.clerkUserId);
        await database.update(safetyReportUploads).set({ objectPath: upload.finalObjectPath })
          .where(and(eq(safetyReportUploads.id, upload.id), eq(safetyReportUploads.objectPath, upload.objectPath)));
      } catch {
        logger.warn({ uploadId: upload.id }, "Temporary safety evidence cleanup failed; scheduled cleanup will retry");
      }
    }
  }
  res.setHeader("Cache-Control", "no-store");
  res.status(201).json(SubmitSafetyReportResponse.parse({
    id: result.report.id,
    reference: result.report.reference,
    duplicate: result.duplicate,
    createdAt: result.report.createdAt,
  }));
});

router.get("/admin/safety-reports", async (req, res) => {
  await requireAdmin(req, database);
  const query = valid(ListAdminSafetyReportsQueryParams, req.query, "INVALID_SAFETY_REPORT_FILTER", "Choose a valid safety report status filter.");
  res.setHeader("Cache-Control", "no-store");
  res.json(ListAdminSafetyReportsResponse.parse(await listAdminSafetyReports(database, query.status)));
});

router.get("/admin/safety-reports/:reportId", async (req, res) => {
  await requireAdmin(req, database);
  const reportId = parsedId(req.params.reportId, GetAdminSafetyReportParams, "reportId", "safety_report");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.json(GetAdminSafetyReportResponse.parse(await adminSafetyReport(reportId, database)));
});

router.patch("/admin/safety-reports/:reportId", async (req, res) => {
  const admin = await requireAdmin(req, database);
  const reportId = parsedId(req.params.reportId, UpdateAdminSafetyReportStatusParams, "reportId", "safety_report");
  const body = valid(UpdateAdminSafetyReportStatusBody, req.body, "INVALID_SAFETY_REPORT_STATUS", "Select a report review status and reload if it changed elsewhere.");
  await database.transaction(async (tx) => {
    const [report] = await tx.select().from(safetyReports).where(eq(safetyReports.id, reportId)).for("update").limit(1);
    if (!report) throw new HttpError(404, "SAFETY_REPORT_NOT_FOUND", "This safety report no longer exists.");
    if (report.version !== body.expectedVersion) throw new HttpError(409, "SAFETY_REPORT_CHANGED", "This report changed in another session. Reload before changing its status.");
    if (report.status !== body.status) {
      const [updated] = await tx.update(safetyReports).set({
        status: body.status,
        version: report.version + 1,
        updatedAt: new Date(),
      }).where(and(eq(safetyReports.id, report.id), eq(safetyReports.version, body.expectedVersion))).returning();
      if (!updated) throw new HttpError(409, "SAFETY_REPORT_CHANGED", "This report changed in another session. Reload before changing its status.");
      await tx.insert(safetyReportEvents).values({
        reportId: report.id, actorUserId: admin.clerkUserId,
        action: "status_changed", fromStatus: report.status, toStatus: body.status,
      });
      await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "safety_report.status_changed", targetId: report.id });
    }
  });
  res.setHeader("Cache-Control", "no-store");
  res.json(UpdateAdminSafetyReportStatusResponse.parse(await adminSafetyReport(reportId, database)));
});

router.post("/admin/safety-reports/:reportId/notes", async (req, res) => {
  const admin = await requireAdmin(req, database);
  const reportId = parsedId(req.params.reportId, AddAdminSafetyReportNoteParams, "reportId", "safety_report");
  const body = valid(AddAdminSafetyReportNoteBody, req.body, "INVALID_SAFETY_REPORT_NOTE", "Enter an internal note of up to 4,000 characters.");
  const text = body.body.trim();
  if (!text) throw new HttpError(400, "INVALID_SAFETY_REPORT_NOTE", "Enter an internal note before saving.");
  const note = await database.transaction(async (tx) => {
    const [report] = await tx.select({ id: safetyReports.id }).from(safetyReports)
      .where(eq(safetyReports.id, reportId)).for("update").limit(1);
    if (!report) throw new HttpError(404, "SAFETY_REPORT_NOT_FOUND", "This safety report no longer exists.");
    const [created] = await tx.insert(safetyReportNotes).values({
      reportId, authorUserId: admin.clerkUserId, body: text,
    }).returning();
    await tx.insert(safetyReportEvents).values({ reportId, actorUserId: admin.clerkUserId, action: "internal_note_added" });
    await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "safety_report.internal_note_added", targetId: reportId });
    const [author] = await tx.select({ email: appUsers.email }).from(appUsers)
      .where(eq(appUsers.clerkUserId, admin.clerkUserId)).limit(1);
    return { ...created, authorEmail: author?.email ?? null };
  });
  res.setHeader("Cache-Control", "no-store");
  res.status(201).json(AddAdminSafetyReportNoteResponse.parse({
    id: note.id, body: note.body, authorEmail: note.authorEmail, createdAt: note.createdAt,
  }));
});

router.delete("/admin/safety-reports/:reportId", async (req, res) => {
  const admin = await requireAdmin(req, database);
  const reportId = parsedId(req.params.reportId, DeleteAdminSafetyReportParams, "reportId", "safety_report");
  const body = valid(DeleteAdminSafetyReportBody, req.body, "INVALID_SAFETY_REPORT_DELETE", "Confirm deletion using the exact report reference shown on screen.");
  await database.transaction(async (tx) => {
    const [report] = await tx.select().from(safetyReports).where(eq(safetyReports.id, reportId)).for("update").limit(1);
    if (!report) throw new HttpError(404, "SAFETY_REPORT_NOT_FOUND", "This safety report no longer exists.");
    if (report.version !== body.expectedVersion || body.confirmationReference !== report.reference) {
      throw new HttpError(409, "SAFETY_REPORT_DELETE_CONFIRMATION_MISMATCH", "The report changed or the confirmation reference did not match. Reload before deleting.");
    }
    const [upload] = await tx.select().from(safetyReportUploads)
      .where(and(eq(safetyReportUploads.reportId, reportId), isNotNull(safetyReportUploads.finalObjectPath)))
      .limit(1).for("update");
    if (upload) {
      const finalPath = upload.finalObjectPath!;
      if (upload.objectPath !== finalPath) await deleteSafetyReportAsset(upload.objectPath, upload.reporterUserId);
      await deleteSafetyReportAsset(finalPath, upload.reporterUserId);
    }
    await tx.insert(safetyReportEvents).values({
      reportId, actorUserId: admin.clerkUserId, action: "deleted", fromStatus: report.status,
    });
    await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "safety_report.deleted", targetId: reportId });
    await tx.delete(safetyReports).where(eq(safetyReports.id, reportId));
  });
  res.json(DeleteAdminSafetyReportResponse.parse({ deleted: true }));
});

router.get("/admin/safety-reports/:reportId/evidence/:uploadId", async (req, res) => {
  await requireAdmin(req, database);
  const reportId = parsedId(req.params.reportId, GetAdminSafetyReportEvidenceParams, "reportId", "safety_report");
  const uploadId = parsedId(req.params.uploadId, GetAdminSafetyReportEvidenceParams, "uploadId", "safety_evidence");
  const upload = await findReportEvidence(reportId, uploadId, database);
  if (!upload?.finalObjectPath || upload.reportId !== reportId) {
    throw new HttpError(404, "SAFETY_EVIDENCE_NOT_FOUND", "The private report evidence is not available.");
  }
  const signedUrl = await createProjectAssetReadUrl(upload.finalObjectPath, safetyReportAssetScope(upload.reporterUserId));
  let upstream: Response;
  try {
    upstream = await fetch(signedUrl, { signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new HttpError(503, "SAFETY_EVIDENCE_UNAVAILABLE", "The private evidence could not be loaded. Reload and retry.");
  }
  if (!upstream.ok || !upstream.body) {
    throw new HttpError(503, "SAFETY_EVIDENCE_UNAVAILABLE", "The private evidence could not be loaded. Reload and retry.");
  }
  res.type("image/webp");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Vary", "Cookie, Authorization");
  res.setHeader("X-Content-Type-Options", "nosniff");
  Readable.fromWeb(upstream.body as import("node:stream/web").ReadableStream)
    .on("error", (error) => res.destroy(error))
    .pipe(res);
});

return router;
}

const router = createSafetyReportsRouter();
export default router;
