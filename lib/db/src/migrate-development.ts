import { migrate } from "drizzle-orm/node-postgres/migrator";
import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import {
  db,
  pool,
  foundationInstallation,
  assertDevelopmentInstallation,
  FOUNDATION_SCHEMA_VERSION,
} from "./index";

if (process.env.APP_ENV !== "development" || process.env.NODE_ENV === "production") {
  throw new Error("This migration command is DEVELOPMENT ONLY. Managed production schema changes use Publish.");
}

try {
  // Check an existing binding BEFORE any DDL. A wrong environment must not be
  // migrated first and rejected only afterwards.
  try {
    const existing = await pool.query<{ environment: string; schema_version: number }>(
      "SELECT environment, schema_version FROM foundation_installation WHERE id = $1",
      ["primary"],
    );
    assertDevelopmentInstallation(existing.rows[0]);
  } catch (error) {
    // Only an absent installation table is valid for the first clean migration.
    if ((error as { code?: string }).code !== "42P01") throw error;
  }
  // Replit checkpoints cover development rollback; this command never targets production.
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../migrations", import.meta.url)) });
  await db.insert(foundationInstallation).values({
    id: "primary", schemaVersion: FOUNDATION_SCHEMA_VERSION, environment: "development",
  }).onConflictDoNothing();
  await db.update(foundationInstallation).set({ schemaVersion: FOUNDATION_SCHEMA_VERSION })
    .where(eq(foundationInstallation.id, "primary"));
  const installation = await db.select().from(foundationInstallation).where(eq(foundationInstallation.id, "primary"));
  if (installation[0]?.environment !== "development" || installation[0]?.schemaVersion !== FOUNDATION_SCHEMA_VERSION) {
    throw new Error("Database installation identity does not match this development environment.");
  }
  process.stdout.write("Development migrations and installation identity verified.\n");
} finally {
  await pool.end();
}
