import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { pool, assertDevelopmentInstallation } from "@workspace/db";
import { observeDatabase, evaluateReadiness } from "../src/lib/readiness";

after(async () => { await pool.end(); });

test("migration guard allows only a clean or correctly bound development installation", () => {
  assert.doesNotThrow(() => assertDevelopmentInstallation(undefined));
  assert.doesNotThrow(() => assertDevelopmentInstallation({ environment: "development", schema_version: 5 }));
});

test("migration guard accepts older development schemas for an ordered upgrade", () => {
  assert.doesNotThrow(() => assertDevelopmentInstallation({ environment: "development", schema_version: 1 }));
});

test("migration guard rejects foreign environments and future schemas before DDL", () => {
  for (const installation of [
    { environment: "production", schema_version: 5 },
    { environment: "staging", schema_version: 5 },
    { environment: "development", schema_version: 6 },
  ]) {
    assert.throws(() => assertDevelopmentInstallation(installation), /identity/);
  }
});
test("real development database has the required installation and binding", async () => {
  const observed = await observeDatabase();
  assert.equal(observed.connected, true);
  assert.equal(observed.schemaVersion, 5);
  assert.equal(observed.databaseEnvironment, "development");
  assert.equal(evaluateReadiness("development", observed).status, "ready");
  assert.equal(evaluateReadiness("production", observed).status, "not_ready");
});

test("versioned migrations install cleanly and constraints reject invalid records", async () => {
  // Transactional test namespace, never a backup. Always rolled back, including on failure.
  const client = await pool.connect();
  const namespace = `foundation_test_${process.pid}`;
  let legacyCampaignId: string | undefined;
  try {
    await client.query("BEGIN");
    await client.query(`CREATE SCHEMA "${namespace}"`);
    await client.query(`SET LOCAL search_path TO "${namespace}"`);
    const folder = fileURLToPath(new URL("../../../lib/db/migrations", import.meta.url));
    const files = (await readdir(folder)).filter((name) => name.endsWith(".sql")).sort();
    assert.ok(files.length > 0);
    for (const filename of files) {
      if (filename.startsWith("0004_")) {
        await client.query(
          "INSERT INTO app_users (clerk_user_id, email, normalized_email, email_verified_at) VALUES ($1,$2,$3,now())",
          ["legacy-owner", "legacy-owner@example.org", "legacy-owner@example.org"],
        );
        const project = await client.query<{ id: string }>(
          `INSERT INTO projects (
            owner_user_id, name, description, token_name, token_symbol, token_details,
            token_contract_address, network, smart_contract_details, website
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
          [
            "legacy-owner", "Legacy Project", "A campaign used to verify task migration.",
            "Legacy Token", "LEG", "Token details used by the migration test.",
            "legacy-contract", "Ethereum", "Contract details used by the migration test.",
            "https://legacy.example.org",
          ],
        );
        const legacyTasks = [{
          type: "other", name: "Open project site", instructions: "Visit the official project site.",
          rewardAmount: "2.5", required: true,
        }];
        const campaign = await client.query<{ id: string }>(
          `INSERT INTO project_campaigns (
            project_id, owner_user_id, name, description, starts_at, ends_at, network,
            token_symbol, tasks, token_distribution_details, gas_payer, published_snapshot
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12::jsonb) RETURNING id`,
          [
            project.rows[0].id, "legacy-owner", "Legacy Campaign", "A campaign used to verify task migration.",
            "2030-01-01T00:00:00.000Z", "2030-02-01T00:00:00.000Z", "Ethereum",
            "LEG", JSON.stringify(legacyTasks), "Rewards follow campaign terms.", "project_owner",
            JSON.stringify({ tasks: legacyTasks }),
          ],
        );
        legacyCampaignId = campaign.rows[0].id;
      }
      const migration = (await readFile(`${folder}/${filename}`, "utf8"))
        .replaceAll('"public".', `"${namespace}".`);
      await client.query(migration);
    }
    assert.ok(legacyCampaignId);
    const backfilled = await client.query<{
      tasks: Array<{ id: string; url: string | null }>;
      published_snapshot: { tasks: Array<{ id: string; url: string | null }> };
      campaign_contract_address: string | null;
    }>("SELECT tasks, published_snapshot, campaign_contract_address FROM project_campaigns WHERE id=$1", [legacyCampaignId]);
    assert.match(backfilled.rows[0].tasks[0].id, /^[a-f0-9-]{36}$/i);
    assert.equal(backfilled.rows[0].tasks[0].url, null);
    assert.equal(backfilled.rows[0].published_snapshot.tasks[0].id, backfilled.rows[0].tasks[0].id);
    assert.equal(backfilled.rows[0].published_snapshot.tasks[0].url, null);
    assert.equal(backfilled.rows[0].campaign_contract_address, null);
    await client.query("UPDATE project_campaigns SET campaign_contract_address=$1 WHERE id=$2", ["campaign-contract-address", legacyCampaignId]);
    const savedContract = await client.query<{ campaign_contract_address: string }>(
      "SELECT campaign_contract_address FROM project_campaigns WHERE id=$1",
      [legacyCampaignId],
    );
    assert.equal(savedContract.rows[0].campaign_contract_address, "campaign-contract-address");

    await client.query("INSERT INTO foundation_installation (id, schema_version, environment) VALUES ($1,$2,$3)", ["primary", 5, "development"]);
    const result = await client.query("SELECT schema_version, environment, installed_at FROM foundation_installation WHERE id=$1", ["primary"]);
    assert.equal(result.rows[0].schema_version, 5);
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

    const taskId = backfilled.rows[0].published_snapshot.tasks[0].id;
    const firstCompletion = await client.query<{ id: string }>(
      "INSERT INTO campaign_task_completions (campaign_id, user_clerk_id, task_id) VALUES ($1,$2,$3) RETURNING id",
      [legacyCampaignId, "legacy-owner", taskId],
    );
    const claimTaskSnapshot = JSON.stringify([{ taskId, completionId: firstCompletion.rows[0].id, rewardAmount: "2.5" }]);
    const failedAttempt = await client.query<{ id: string }>(
      `INSERT INTO campaign_claim_attempts (
        campaign_id, clerk_user_id, network_id, wallet_address, wallet_identity, attempt_number,
        task_snapshot, reward_amount, token_symbol, gas_payer, status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11) RETURNING id`,
      [
        legacyCampaignId, "legacy-owner", "ethereum", "0x000000000000000000000000000000000000dEaD",
        "0x000000000000000000000000000000000000dead", 1, claimTaskSnapshot, "2.5", "LEG", "user", "failed",
      ],
    );
    const verifiedAttempt = await client.query<{ id: string }>(
      `INSERT INTO campaign_claim_attempts (
        campaign_id, clerk_user_id, network_id, wallet_address, wallet_identity, attempt_number,
        task_snapshot, reward_amount, token_symbol, gas_payer, status, transaction_hash, verified_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12,now()) RETURNING id`,
      [
        legacyCampaignId, "legacy-owner", "ethereum", "0x000000000000000000000000000000000000dEaD",
        "0x000000000000000000000000000000000000dead", 2, claimTaskSnapshot, "2.5", "LEG", "user", "verified", "0xabc123",
      ],
    );
    await client.query(
      "INSERT INTO campaign_claim_task_items (attempt_id, completion_id, task_id, reward_amount, status) VALUES ($1,$2,$3,$4,$5)",
      [verifiedAttempt.rows[0].id, firstCompletion.rows[0].id, taskId, "2.5", "claimed"],
    );
    await client.query("SAVEPOINT duplicate_wallet_claim_attempt");
    await assert.rejects(client.query(
      `INSERT INTO campaign_claim_attempts (
        campaign_id, clerk_user_id, network_id, wallet_address, wallet_identity, attempt_number,
        task_snapshot, reward_amount, token_symbol, gas_payer, status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11)`,
      [
        legacyCampaignId, "legacy-owner", "ethereum", "0x000000000000000000000000000000000000dEaD",
        "0x000000000000000000000000000000000000dead", 3, claimTaskSnapshot, "2.5", "LEG", "user", "failed",
      ],
    ), (error: { code?: string; constraint?: string }) =>
      error.code === "23514" && error.constraint === "campaign_claim_attempt_number_valid");
    await client.query("ROLLBACK TO SAVEPOINT duplicate_wallet_claim_attempt");
    await client.query("SAVEPOINT duplicate_wallet_claimed_task");
    await assert.rejects(client.query(
      "INSERT INTO campaign_claim_task_items (attempt_id, completion_id, task_id, reward_amount, status) VALUES ($1,$2,$3,$4,$5)",
      [failedAttempt.rows[0].id, firstCompletion.rows[0].id, taskId, "2.5", "reserved"],
    ), (error: { code?: string; constraint?: string }) =>
      error.code === "23505" && error.constraint === "campaign_claim_completion_active_unique");
    await client.query("ROLLBACK TO SAVEPOINT duplicate_wallet_claimed_task");
    await client.query("SAVEPOINT duplicate_task_completion");
    await assert.rejects(
      client.query(
        "INSERT INTO campaign_task_completions (campaign_id, user_clerk_id, task_id) VALUES ($1,$2,$3)",
        [legacyCampaignId, "legacy-owner", taskId],
      ),
      (error: { code?: string; constraint?: string }) =>
        error.code === "23505" && error.constraint === "campaign_task_completions_user_campaign_task_unique",
    );
    await client.query("ROLLBACK TO SAVEPOINT duplicate_task_completion");
    await client.query(
      "INSERT INTO app_users (clerk_user_id, email, normalized_email, email_verified_at) VALUES ($1,$2,$3,now())",
      ["other-user", "other-user@example.org", "other-user@example.org"],
    );
    await client.query(
      "INSERT INTO campaign_task_completions (campaign_id, user_clerk_id, task_id) VALUES ($1,$2,$3)",
      [legacyCampaignId, "other-user", taskId],
    );
    const isolatedProgress = await client.query(
      "SELECT user_clerk_id FROM campaign_task_completions WHERE campaign_id=$1 AND task_id=$2",
      [legacyCampaignId, taskId],
    );
    assert.equal(isolatedProgress.rowCount, 2);
    const otherCampaign = await client.query<{ id: string }>(
      `INSERT INTO project_campaigns (
        project_id, owner_user_id, name, description, starts_at, ends_at, network,
        token_symbol, tasks, token_distribution_details, gas_payer, published_snapshot
      )
      SELECT
        project_id, owner_user_id, name || ' second campaign', description, starts_at, ends_at, network,
        token_symbol, tasks, token_distribution_details, gas_payer, published_snapshot
      FROM project_campaigns WHERE id=$1 RETURNING id`,
      [legacyCampaignId],
    );
    await client.query(
      "INSERT INTO campaign_task_completions (campaign_id, user_clerk_id, task_id) VALUES ($1,$2,$3)",
      [otherCampaign.rows[0].id, "legacy-owner", taskId],
    );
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
