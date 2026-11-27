import { pool, FOUNDATION_SCHEMA_VERSION } from "@workspace/db";
import { GetFoundationStatusResponse } from "@workspace/api-zod";
import type { AppEnvironment } from "./config";

export type FoundationStatus = ReturnType<typeof GetFoundationStatusResponse.parse>;
export type ReadinessProbe = () => Promise<FoundationStatus>;

export interface DatabaseObservation {
  connected: boolean;
  schemaVersion: number | null;
  databaseEnvironment: string | null;
}

/** Pure evaluation shared by the live probe and negative-path tests. */
export function evaluateReadiness(
  environment: AppEnvironment,
  observation: DatabaseObservation,
  draining = false,
): FoundationStatus {
  const migrated = observation.schemaVersion === FOUNDATION_SCHEMA_VERSION;
  const isolated = observation.databaseEnvironment === environment;
  const checks: FoundationStatus["checks"] = [
    {
      id: "api", label: "API service", status: draining ? "failed" : "passed",
      message: draining ? "The service is shutting down." : "The API is accepting requests.",
    },
    {
      id: "database", label: "PostgreSQL connection",
      status: observation.connected ? "passed" : "failed",
      message: observation.connected ? "The database responded to a live query." : "The database is unavailable.",
    },
    {
      id: "migrations", label: "Database foundation",
      status: migrated ? "passed" : "failed",
      message: migrated ? "The required foundation schema is installed." : "The required foundation schema is not ready.",
    },
    {
      id: "isolation", label: "Environment isolation",
      status: isolated && migrated ? "passed" : "failed",
      message: isolated && migrated ? "The database is bound to this application environment." : "The database environment could not be verified.",
    },
  ];
  return GetFoundationStatusResponse.parse({
    application: "Airdroplaunchpad.io", phase: "Foundation",
    status: checks.every((check) => check.status === "passed") ? "ready" : "not_ready",
    checkedAt: new Date(), environment, checks, documentationUrl: "/api/docs",
  });
}

export async function observeDatabase(): Promise<DatabaseObservation> {
  let connected = false;
  try {
    const client = await pool.connect();
    try {
      await client.query("SELECT 1");
      connected = true;
      const result = await client.query<{ schema_version: number; environment: string }>({
        text: "SELECT schema_version, environment FROM foundation_installation WHERE id = $1",
        values: ["primary"],
      });
      return {
        connected, schemaVersion: result.rows[0]?.schema_version ?? null,
        databaseEnvironment: result.rows[0]?.environment ?? null,
      };
    } finally {
      client.release();
    }
  } catch {
    // Never return/log a raw database error, connection URL, hostname or credential.
    return { connected, schemaVersion: null, databaseEnvironment: null };
  }
}

export function createReadinessProbe(environment: AppEnvironment, isDraining: () => boolean): ReadinessProbe {
  return async () => evaluateReadiness(environment, await observeDatabase(), isDraining());
}
