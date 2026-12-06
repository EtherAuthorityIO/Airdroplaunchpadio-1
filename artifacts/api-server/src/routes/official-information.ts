import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { and, eq, gt, lt, or, sql } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import sanitizeHtml from "sanitize-html";
import {
  CompleteAdminOfficialRoadmapUploadBody,
  CompleteAdminOfficialRoadmapUploadParams,
  CreateAdminOfficialRoadmapUploadBody,
  DeleteAdminOfficialRoadmapBody,
  GetAdminOfficialInformationResponse,
  GetPublicOfficialInformationResponse,
  UpdateAdminOfficialAirdropDetailsBody,
  UpdateAdminOfficialRoadmapBody,
  UpdateAdminOfficialTokenDetailsBody,
} from "@workspace/api-zod";
import {
  adminActivity,
  db,
  officialInformation,
  officialInformationUploads,
  type OfficialInformation as OfficialInformationRow,
} from "@workspace/db";
import { HttpError } from "../middlewares/errors";
import { requireAdmin } from "../lib/authz";
import {
  createProjectAssetUpload,
  deleteProjectAsset,
  openProjectAsset,
  verifyProjectAssetPdf,
} from "../lib/project-asset-storage";
import { logger } from "../lib/logger";

const SINGLETON_ID = "primary";
const STORAGE_SCOPE = "official-information";
const MAX_PDF_BYTES = 20 * 1024 * 1024;
const UPLOAD_TTL_MS = 20 * 60 * 1000;
const PUBLIC_PDF_URL = "/api/official-information/roadmap.pdf";
const ADMIN_PDF_URL = "/api/admin/official-information/roadmap.pdf";

export interface OfficialInformationStorage {
  createUpload(): Promise<{ uploadURL: string; objectPath: string }>;
  verifyPdf(objectPath: string, expectedSize: number): Promise<void>;
  delete(objectPath: string): Promise<void>;
  open(objectPath: string): Promise<{ stream: Readable; contentLength?: string }>;
}

const defaultStorage: OfficialInformationStorage = {
  createUpload: () => createProjectAssetUpload(STORAGE_SCOPE),
  verifyPdf: (objectPath, expectedSize) => verifyProjectAssetPdf(objectPath, STORAGE_SCOPE, expectedSize),
  delete: (objectPath) => deleteProjectAsset(objectPath, STORAGE_SCOPE),
  open: async (objectPath) => {
    const response = await openProjectAsset(objectPath, STORAGE_SCOPE);
    if (!response.body) {
      throw new HttpError(503, "OBJECT_STORAGE_UNAVAILABLE", "The PDF could not be loaded from private storage. Please retry.");
    }
    return {
      stream: Readable.fromWeb(response.body as import("node:stream/web").ReadableStream),
      contentLength: response.headers.get("content-length") ?? undefined,
    };
  },
};

export function sanitizeOfficialInformationHtml(value: string): string {
  return sanitizeHtml(value, {
    allowedTags: [
      "h1", "h2", "h3", "h4", "p", "br", "strong", "b", "em", "i", "u", "s",
      "span", "ul", "ol", "li", "a", "blockquote", "hr", "table", "thead",
      "tbody", "tr", "th", "td", "div",
    ],
    allowedAttributes: {
      "*": ["style"],
      a: ["href", "target", "rel"],
      td: ["colspan", "rowspan"],
      th: ["colspan", "rowspan"],
    },
    allowedStyles: {
      "*": {
        color: [/^#[0-9a-f]{3,8}$/i, /^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/],
        "text-align": [/^(left|right|center|justify)$/],
      },
    },
    allowedSchemes: ["https", "http", "mailto"],
    allowProtocolRelative: false,
    transformTags: {
      a: (_tag, attrs) => ({
        tagName: "a",
        attribs: { ...attrs, target: "_blank", rel: "noopener noreferrer nofollow" },
      }),
    },
  });
}

function plainText(html: string): string {
  return sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} }).trim();
}

function safePdfFileName(value: string): string {
  const fileName = value.trim().normalize("NFC");
  if (
    fileName.length < 5
    || fileName.length > 180
    || /[\\/\u0000-\u001f\u007f]/.test(fileName)
    || !fileName.toLowerCase().endsWith(".pdf")
  ) {
    throw new HttpError(400, "INVALID_ROADMAP_FILENAME", "Choose a PDF file with a valid filename.");
  }
  return fileName;
}

function safeDisposition(fileName: string, download: boolean): string {
  const asciiName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_") || "roadmap.pdf";
  return `${download ? "attachment" : "inline"}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

function isDownloadRequested(req: Request): boolean {
  return req.query.download === "true" || req.query.download === "1";
}

async function getInformation(database: typeof db): Promise<OfficialInformationRow> {
  const [row] = await database.select().from(officialInformation)
    .where(eq(officialInformation.id, SINGLETON_ID)).limit(1);
  if (!row) {
    throw new HttpError(503, "OFFICIAL_INFORMATION_NOT_INITIALIZED", "Official information has not been initialized.");
  }
  return row;
}

function adminPayload(row: OfficialInformationRow) {
  return GetAdminOfficialInformationResponse.parse({
    roadmapTitle: row.roadmapTitle,
    roadmapFileName: row.roadmapFileName,
    roadmapIsActive: row.roadmapIsActive,
    roadmapPreviewUrl: row.roadmapObjectPath ? ADMIN_PDF_URL : null,
    tokenDetailsHtml: row.tokenDetailsHtml,
    tokenDetailsIsActive: row.tokenDetailsIsActive,
    airdropDetailsHtml: row.airdropDetailsHtml,
    airdropDetailsIsActive: row.airdropDetailsIsActive,
    version: row.version,
    updatedAt: row.updatedAt,
  });
}

async function getAdminPayload(database: typeof db) {
  return adminPayload(await getInformation(database));
}

async function addCleanupRow(
  transaction: Parameters<Parameters<typeof db.transaction>[0]>[0],
  adminId: string,
  objectPath: string | null,
  fileName: string | null,
  now: Date,
): Promise<void> {
  if (!objectPath) return;
  await transaction.insert(officialInformationUploads).values({
    objectPath,
    fileName: fileName || "removed-roadmap.pdf",
    expectedSize: 1,
    createdBy: adminId,
    status: "cleanup",
    expiresAt: now,
  }).onConflictDoNothing();
}

async function cleanupUnreferencedAssets(
  database: typeof db,
  storage: OfficialInformationStorage,
  now = new Date(),
): Promise<void> {
  try {
    const rows = await database.select().from(officialInformationUploads).where(or(
      eq(officialInformationUploads.status, "cleanup"),
      lt(officialInformationUploads.expiresAt, now),
    )).limit(25);
    for (const upload of rows) {
      const [referenced] = await database.select({ id: officialInformation.id })
        .from(officialInformation)
        .where(eq(officialInformation.roadmapObjectPath, upload.objectPath))
        .limit(1);
      if (referenced) {
        await database.delete(officialInformationUploads)
          .where(eq(officialInformationUploads.id, upload.id));
        continue;
      }
      if (upload.status === "pending" && upload.expiresAt > now) continue;
      try {
        await storage.delete(upload.objectPath);
        await database.delete(officialInformationUploads)
          .where(eq(officialInformationUploads.id, upload.id));
      } catch (error) {
        logger.warn({ error, uploadId: upload.id }, "Private roadmap upload cleanup will retry");
      }
    }
  } catch (error) {
    logger.warn({ error }, "Private roadmap upload cleanup could not run");
  }
}

export function startOfficialInformationStorageCleanup(
  database: typeof db = db,
  storage: OfficialInformationStorage = defaultStorage,
): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await cleanupUnreferencedAssets(database, storage);
    } finally {
      running = false;
    }
  };
  void tick();
  const timer = setInterval(() => { void tick(); }, 5 * 60 * 1000);
  timer.unref();
  return () => clearInterval(timer);
}

async function sendPdf(
  response: Response,
  storage: OfficialInformationStorage,
  objectPath: string | null,
  fileName: string | null,
  download: boolean,
  cacheControl: string,
): Promise<void> {
  if (!objectPath || !fileName) {
    throw new HttpError(404, "ROADMAP_NOT_AVAILABLE", "No roadmap PDF is available.");
  }
  const file = await storage.open(objectPath);
  response.status(200)
    .setHeader("Content-Type", "application/pdf")
    .setHeader("Content-Disposition", safeDisposition(fileName, download))
    .setHeader("Cache-Control", cacheControl)
    .setHeader("X-Content-Type-Options", "nosniff");
  if (file.contentLength && /^\d+$/.test(file.contentLength)) {
    response.setHeader("Content-Length", file.contentLength);
  }
  try {
    await pipeline(file.stream, response);
  } catch (error) {
    logger.warn({ error }, "Roadmap PDF streaming failed");
    if (!response.destroyed) response.destroy();
  }
}

export function createOfficialInformationRouter(
  database: typeof db = db,
  storage: OfficialInformationStorage = defaultStorage,
): IRouter {
  const router: IRouter = Router();

  router.get("/site/official-information", async (_req, res): Promise<void> => {
    const row = await getInformation(database);
    res.json(GetPublicOfficialInformationResponse.parse({
      roadmap: row.roadmapIsActive && row.roadmapObjectPath && row.roadmapFileName
        ? {
            title: row.roadmapTitle,
            fileName: row.roadmapFileName,
            documentUrl: PUBLIC_PDF_URL,
          }
        : null,
      tokenDetails: row.tokenDetailsIsActive && plainText(row.tokenDetailsHtml)
        ? { html: sanitizeOfficialInformationHtml(row.tokenDetailsHtml) }
        : null,
      airdropDetails: row.airdropDetailsIsActive && plainText(row.airdropDetailsHtml)
        ? { html: sanitizeOfficialInformationHtml(row.airdropDetailsHtml) }
        : null,
    }));
  });

  router.get("/admin/official-information", async (req, res): Promise<void> => {
    await requireAdmin(req, database);
    res.json(await getAdminPayload(database));
  });

  const updateContent = (section: "token" | "airdrop") => async (req: Request, res: Response): Promise<void> => {
    const admin = await requireAdmin(req, database);
    const Schema = section === "token" ? UpdateAdminOfficialTokenDetailsBody : UpdateAdminOfficialAirdropDetailsBody;
    const parsed = Schema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, "INVALID_OFFICIAL_INFORMATION", "Check the formatted content and publication setting, then try again.");
    }
    const sanitizedHtml = sanitizeOfficialInformationHtml(parsed.data.html);
    if (sanitizedHtml.length > 100_000) {
      throw new HttpError(400, "OFFICIAL_INFORMATION_TOO_LARGE", "Keep each information section under 100,000 characters.");
    }
    if (parsed.data.isActive && !plainText(sanitizedHtml)) {
      throw new HttpError(400, "EMPTY_OFFICIAL_INFORMATION", "Add content before publishing this section.");
    }

    const now = new Date();
    const [updated] = await database.transaction(async (transaction) => {
      const [saved] = await transaction.update(officialInformation).set({
        ...(section === "token"
          ? { tokenDetailsHtml: sanitizedHtml, tokenDetailsIsActive: parsed.data.isActive }
          : { airdropDetailsHtml: sanitizedHtml, airdropDetailsIsActive: parsed.data.isActive }),
        updatedBy: admin.clerkUserId,
        updatedAt: now,
        version: sql`${officialInformation.version} + 1`,
      }).where(and(
        eq(officialInformation.id, SINGLETON_ID),
        eq(officialInformation.version, parsed.data.expectedVersion),
      )).returning();
      if (!saved) {
        throw new HttpError(409, "OFFICIAL_INFORMATION_VERSION_CONFLICT", "Another Admin session changed this information. Refresh the page and review the latest content.");
      }
      await transaction.insert(adminActivity).values({
        actorUserId: admin.clerkUserId,
        action: section === "token" ? "official_information.token_details_updated" : "official_information.airdrop_details_updated",
        targetId: SINGLETON_ID,
      });
      return [saved];
    });
    res.json(adminPayload(updated));
  };

  router.patch("/admin/official-information/token-details", updateContent("token"));
  router.patch("/admin/official-information/airdrop-details", updateContent("airdrop"));

  router.patch("/admin/official-information/roadmap", async (req, res): Promise<void> => {
    const admin = await requireAdmin(req, database);
    const parsed = UpdateAdminOfficialRoadmapBody.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, "INVALID_ROADMAP_SETTINGS", "Check the roadmap title and publication setting.");
    }
    const title = parsed.data.title.trim();
    if (parsed.data.isActive && (!title || title.length > 180)) {
      throw new HttpError(400, "ROADMAP_TITLE_REQUIRED", "Add a title before publishing the roadmap.");
    }
    const current = await getInformation(database);
    if (parsed.data.isActive && !current.roadmapObjectPath) {
      throw new HttpError(400, "ROADMAP_PDF_REQUIRED", "Upload and verify the roadmap PDF before publishing it.");
    }
    const [updated] = await database.transaction(async (transaction) => {
      const [saved] = await transaction.update(officialInformation).set({
        roadmapTitle: title,
        roadmapIsActive: parsed.data.isActive,
        updatedBy: admin.clerkUserId,
        updatedAt: new Date(),
        version: sql`${officialInformation.version} + 1`,
      }).where(and(
        eq(officialInformation.id, SINGLETON_ID),
        eq(officialInformation.version, parsed.data.expectedVersion),
      )).returning();
      if (!saved) {
        throw new HttpError(409, "OFFICIAL_INFORMATION_VERSION_CONFLICT", "Another Admin session changed this information. Refresh the page and review the latest content.");
      }
      await transaction.insert(adminActivity).values({
        actorUserId: admin.clerkUserId,
        action: "official_information.roadmap_updated",
        targetId: SINGLETON_ID,
      });
      return [saved];
    });
    res.json(adminPayload(updated));
  });

  router.post("/admin/official-information/roadmap/uploads", async (req, res): Promise<void> => {
    const admin = await requireAdmin(req, database);
    const parsed = CreateAdminOfficialRoadmapUploadBody.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, "INVALID_ROADMAP_UPLOAD", "Choose a PDF file no larger than 20 MB.");
    }
    const fileName = safePdfFileName(parsed.data.fileName);
    if (parsed.data.contentType !== "application/pdf" || parsed.data.size > MAX_PDF_BYTES) {
      throw new HttpError(400, "INVALID_ROADMAP_UPLOAD", "Choose a PDF file no larger than 20 MB.");
    }
    await cleanupUnreferencedAssets(database, storage);
    const [pending] = await database.select({ count: sql<number>`count(*)::int` })
      .from(officialInformationUploads)
      .where(and(
        eq(officialInformationUploads.createdBy, admin.clerkUserId),
        eq(officialInformationUploads.status, "pending"),
        gt(officialInformationUploads.expiresAt, new Date()),
      ));
    if ((pending?.count ?? 0) >= 3) {
      throw new HttpError(429, "ROADMAP_UPLOAD_LIMIT", "Finish or wait for an existing roadmap upload before starting another.");
    }
    const upload = await storage.createUpload();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + UPLOAD_TTL_MS);
    try {
      const [session] = await database.insert(officialInformationUploads).values({
        objectPath: upload.objectPath,
        fileName,
        expectedSize: parsed.data.size,
        createdBy: admin.clerkUserId,
        status: "pending",
        expiresAt,
      }).returning();
      if (!session) throw new Error("The upload session could not be created.");
      res.status(201).json({
        uploadId: session.id,
        uploadURL: upload.uploadURL,
        expiresAt: session.expiresAt,
      });
    } catch (error) {
      await storage.delete(upload.objectPath).catch(() => undefined);
      throw error;
    }
  });

  router.post("/admin/official-information/roadmap/uploads/:uploadId/complete", async (req, res): Promise<void> => {
    const admin = await requireAdmin(req, database);
    const params = CompleteAdminOfficialRoadmapUploadParams.safeParse(req.params);
    const body = CompleteAdminOfficialRoadmapUploadBody.safeParse(req.body);
    if (!params.success || !body.success) {
      throw new HttpError(400, "INVALID_ROADMAP_UPLOAD", "The roadmap upload details are invalid.");
    }
    const [session] = await database.select().from(officialInformationUploads).where(and(
      eq(officialInformationUploads.id, params.data.uploadId),
      eq(officialInformationUploads.createdBy, admin.clerkUserId),
      eq(officialInformationUploads.status, "pending"),
    )).limit(1);
    if (!session || session.expiresAt <= new Date()) {
      throw new HttpError(404, "ROADMAP_UPLOAD_NOT_FOUND", "This upload has expired. Start the PDF upload again.");
    }
    const current = await getInformation(database);
    if (current.version !== body.data.expectedVersion) {
      throw new HttpError(409, "OFFICIAL_INFORMATION_VERSION_CONFLICT", "Another Admin session changed this information. Refresh the page before attaching the PDF.");
    }
    const title = body.data.title.trim();
    if (!title) {
      throw new HttpError(400, "ROADMAP_TITLE_REQUIRED", "Add a title for this roadmap PDF.");
    }
    await storage.verifyPdf(session.objectPath, session.expectedSize);
    const now = new Date();
    const [updated] = await database.transaction(async (transaction) => {
      const [saved] = await transaction.update(officialInformation).set({
        roadmapTitle: title,
        roadmapFileName: session.fileName,
        roadmapObjectPath: session.objectPath,
        updatedBy: admin.clerkUserId,
        updatedAt: now,
        version: sql`${officialInformation.version} + 1`,
      }).where(and(
        eq(officialInformation.id, SINGLETON_ID),
        eq(officialInformation.version, body.data.expectedVersion),
      )).returning();
      if (!saved) {
        throw new HttpError(409, "OFFICIAL_INFORMATION_VERSION_CONFLICT", "Another Admin session changed this information. Refresh the page before attaching the PDF.");
      }
      await transaction.delete(officialInformationUploads)
        .where(eq(officialInformationUploads.id, session.id));
      await addCleanupRow(transaction, admin.clerkUserId, current.roadmapObjectPath, current.roadmapFileName, now);
      await transaction.insert(adminActivity).values({
        actorUserId: admin.clerkUserId,
        action: "official_information.roadmap_pdf_replaced",
        targetId: SINGLETON_ID,
      });
      return [saved];
    });
    await cleanupUnreferencedAssets(database, storage, now);
    res.json(adminPayload(updated));
  });

  router.delete("/admin/official-information/roadmap", async (req, res): Promise<void> => {
    const admin = await requireAdmin(req, database);
    const parsed = DeleteAdminOfficialRoadmapBody.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(400, "INVALID_ROADMAP_DELETE", "Refresh the roadmap settings and try again.");
    }
    const current = await getInformation(database);
    const now = new Date();
    const [updated] = await database.transaction(async (transaction) => {
      const [saved] = await transaction.update(officialInformation).set({
        roadmapTitle: "",
        roadmapFileName: null,
        roadmapObjectPath: null,
        roadmapIsActive: false,
        updatedBy: admin.clerkUserId,
        updatedAt: now,
        version: sql`${officialInformation.version} + 1`,
      }).where(and(
        eq(officialInformation.id, SINGLETON_ID),
        eq(officialInformation.version, parsed.data.expectedVersion),
      )).returning();
      if (!saved) {
        throw new HttpError(409, "OFFICIAL_INFORMATION_VERSION_CONFLICT", "Another Admin session changed this information. Refresh the page before removing the roadmap.");
      }
      await addCleanupRow(transaction, admin.clerkUserId, current.roadmapObjectPath, current.roadmapFileName, now);
      await transaction.insert(adminActivity).values({
        actorUserId: admin.clerkUserId,
        action: "official_information.roadmap_deleted",
        targetId: SINGLETON_ID,
      });
      return [saved];
    });
    await cleanupUnreferencedAssets(database, storage, now);
    res.json(adminPayload(updated));
  });

  router.get("/official-information/roadmap.pdf", async (req, res): Promise<void> => {
    const row = await getInformation(database);
    if (!row.roadmapIsActive) {
      throw new HttpError(404, "ROADMAP_NOT_AVAILABLE", "No published roadmap PDF is available.");
    }
    await sendPdf(res, storage, row.roadmapObjectPath, row.roadmapFileName, isDownloadRequested(req), "private, no-store");
  });

  router.get("/admin/official-information/roadmap.pdf", async (req, res): Promise<void> => {
    await requireAdmin(req, database);
    const row = await getInformation(database);
    await sendPdf(res, storage, row.roadmapObjectPath, row.roadmapFileName, isDownloadRequested(req), "private, no-store");
  });

  return router;
}

export default createOfficialInformationRouter();
