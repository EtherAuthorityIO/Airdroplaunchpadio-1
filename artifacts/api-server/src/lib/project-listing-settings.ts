import { eq } from "drizzle-orm";
import { db, platformSettings } from "@workspace/db";
import type { ProjectDocumentRole } from "@workspace/db";

export const DEFAULT_PROJECT_DOCUMENT_SIZE_BYTES = 20 * 1024 * 1024;
export const MAX_PROJECT_DOCUMENT_SIZE_BYTES = 100 * 1024 * 1024;
export const DEFAULT_REQUIRED_PROJECT_DOCUMENTS: ProjectDocumentRole[] = ["whitepaper"];

export async function readProjectListingSettings() {
  const [settings] = await db.select({
    maxDocumentSizeBytes: platformSettings.projectDocumentMaxBytes,
    requiredDocuments: platformSettings.projectRequiredDocuments,
  }).from(platformSettings)
    .where(eq(platformSettings.id, "primary"))
    .limit(1);
  return {
    maxDocumentSizeBytes: settings?.maxDocumentSizeBytes ?? DEFAULT_PROJECT_DOCUMENT_SIZE_BYTES,
    requiredDocuments: settings?.requiredDocuments ?? DEFAULT_REQUIRED_PROJECT_DOCUMENTS,
  };
}

