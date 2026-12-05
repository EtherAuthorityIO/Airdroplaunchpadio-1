import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  connectionTimeoutMillis: 3_000,
  idleTimeoutMillis: 10_000,
  statement_timeout: 3_000,
  query_timeout: 3_500,
  application_name: "airdroplaunchpad-api",
});
export const db = drizzle(pool, { schema });

export function createDatabase(
  connectionString: string,
  options: Omit<ConstructorParameters<typeof Pool>[0], "connectionString"> = {},
) {
  const isolatedPool = new Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 3_000,
    idleTimeoutMillis: 10_000,
    statement_timeout: 3_000,
    query_timeout: 3_500,
    ...options,
  });
  return { pool: isolatedPool, db: drizzle(isolatedPool, { schema }) };
}

export * from "./schema";
export * from "./migration-guard";
