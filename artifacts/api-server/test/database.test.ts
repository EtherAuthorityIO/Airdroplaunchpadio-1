import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { pool, assertDevelopmentInstallation } from "@workspace/db";
import { observeDatabase, evaluateReadiness } from "../src/lib/readiness";

after(async () => { await pool.end(); });

test("migration guard allows only a clean or correctly bound development installation", () => {
  assert.doesNotThrow(() => assertDevelopmentInstallation(undefined));
  assert.doesNotThrow(() => assertDevelopmentInstallation({ environment: "development", schema_version: 4 }));
});

test("migration guard accepts older development schemas for an ordered upgrade", () => {
  assert.doesNotThrow(() => assertDevelopmentInstallation({ environment: "development", schema_version: 1 }));
});

test("migration guard rejects foreign environments and future schemas before DDL", () => {
  for (const installation of [
    { environment: "production", schema_version: 4 },
    { environment: "staging", schema_version: 4 },
    { environment: "development", schema_version: 5 },
  ]) {
    assert.throws(() => assertDevelopmentInstallation(installation), /identity/);
  }
});
test("real development database has the required installation and binding", async () => {
  const observed = await observeDatabase();
  assert.equal(observed.connected, true);
  assert.equal(observed.schemaVersion, 4);
  assert.equal(observed.databaseEnvironment, "development");
  assert.equal(evaluateReadiness("development", observed).status, "ready");
  assert.equal(evaluateReadiness("production", observed).status, "not_ready");
});

test("versioned migrations install cleanly and constraints reject invalid records", async () => {
  // Transactional test namespace, never a backup. Always rolled back, including on failure.
  const client = await pool.connect();
  const namespace = `foundation_test_${process.pid}`;
  try {
    await client.query("BEGIN");
    await client.query(`CREATE SCHEMA "${namespace}"`);
    await client.query(`SET LOCAL search_path TO "${namespace}"`);
    const folder = fileURLToPath(new URL("../../../lib/db/migrations", import.meta.url));
    const files = (await readdir(folder)).filter((name) => name.endsWith(".sql")).sort();
    assert.ok(files.length > 0);
    for (const filename of files) {
      const migration = (await readFile(`${folder}/${filename}`, "utf8"))
        .replaceAll('"public".', `"${namespace}".`);
      await client.query(migration);
    }
    await client.query("INSERT INTO foundation_installation (id, schema_version, environment) VALUES ($1,$2,$3)", ["primary", 4, "development"]);
    const result = await client.query("SELECT schema_version, environment, installed_at FROM foundation_installation WHERE id=$1", ["primary"]);
    assert.equal(result.rows[0].schema_version, 4);
    assert.ok(result.rows[0].installed_at instanceof Date);
    await client.query(
      "INSERT INTO app_users (clerk_user_id, email, normalized_email, email_verified_at) VALUES ($1,$2,$3,now())",
      ["clerk-user-a", "example@gmail.com", "example@gmail.com"],
    );
    await client.query("SAVEPOINT duplicate_email");
    await assert.rejects(
      client.query(
        "INSERT INTO app_users (clerk_user_id, email, normalized_email, email_verified_at) VALUES ($1,$2,$3,now())",
        ["clerk-user-b", "example+1@gmail.com", "example@gmail.com"],
      ),
      (error: { code?: string; constraint?: string }) =>
        error.code === "23505" && error.constraint === "app_users_normalized_email_unique",
    );
    await client.query("ROLLBACK TO SAVEPOINT duplicate_email");
    for (const invalid of [
      [0, "development"],
      [4, "unknown"],
    ]) {
      await client.query("SAVEPOINT invalid_input");
      await assert.rejects(client.query(
        "UPDATE foundation_installation SET schema_version=$1, environment=$2 WHERE id='primary'", invalid,
      ), (error: { code?: string }) => error.code === "23514");
      await client.query("ROLLBACK TO SAVEPOINT invalid_input");
    }
    await client.query("SAVEPOINT invalid_identity");
    await assert.rejects(client.query(
      "INSERT INTO foundation_installation (id, schema_version, environment) VALUES ($1,$2,$3)",
      ["other", 4, "development"],
    ), (error: { code?: string }) => error.code === "23514");
    await client.query("ROLLBACK TO SAVEPOINT invalid_identity");
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
  const orphaned = await pool.query("SELECT 1 FROM information_schema.schemata WHERE schema_name=$1", [namespace]);
  assert.equal(orphaned.rowCount, 0);
});
