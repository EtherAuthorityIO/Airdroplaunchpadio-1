import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { pool, assertDevelopmentInstallation, FOUNDATION_SCHEMA_VERSION } from "@workspace/db";
import { observeDatabase, evaluateReadiness } from "../src/lib/readiness";

after(async () => { await pool.end(); });

test("migration guard allows only a clean or correctly bound development installation", () => {
  assert.doesNotThrow(() => assertDevelopmentInstallation(undefined));
  assert.doesNotThrow(() => assertDevelopmentInstallation({ environment: "development", schema_version: FOUNDATION_SCHEMA_VERSION }));
});

test("migration guard accepts older development schemas for an ordered upgrade", () => {
  assert.doesNotThrow(() => assertDevelopmentInstallation({ environment: "development", schema_version: 1 }));
});

test("migration guard rejects foreign environments and future schemas before DDL", () => {
  for (const installation of [
    { environment: "production", schema_version: FOUNDATION_SCHEMA_VERSION },
    { environment: "staging", schema_version: FOUNDATION_SCHEMA_VERSION },
    { environment: "development", schema_version: FOUNDATION_SCHEMA_VERSION + 1 },
  ]) {
    assert.throws(() => assertDevelopmentInstallation(installation), /identity/);
  }
});
test("real development database has the required installation and binding", async () => {
  const observed = await observeDatabase();
  assert.equal(observed.connected, true);
  assert.equal(observed.schemaVersion, FOUNDATION_SCHEMA_VERSION);
  assert.equal(observed.databaseEnvironment, "development");
  assert.equal(evaluateReadiness("development", observed).status, "ready");
  assert.equal(evaluateReadiness("production", observed).status, "not_ready");
});

test("versioned migrations install cleanly and constraints reject invalid records", async () => {
  // Transactional test namespace, never a backup. Always rolled back, including on failure.
  const client = await pool.connect();
  const namespace = `foundation_test_${process.pid}`;
  let legacyProjectId: string | undefined;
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
        legacyProjectId = project.rows[0].id;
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
      if (filename.startsWith("0032_")) {
        await client.query(
          "INSERT INTO footer_settings (id, social_links) VALUES ('primary',$1::jsonb)",
          [JSON.stringify([{ platform: "x", url: "https://x.com/launchpad" }])],
        );
      }
      const migration = (await readFile(`${folder}/${filename}`, "utf8"))
        .replaceAll('"public".', `"${namespace}".`);
      await client.query(migration);
    }
    assert.ok(legacyCampaignId);
    assert.ok(legacyProjectId);
    const linkedVotingDraft = await client.query<{
      owner_user_id: string;
      status: string;
      positive_vote_target: number;
      minimum_participation: number | null;
      reward_configuration_required: boolean;
      is_enabled: boolean;
      is_publicly_visible: boolean;
      contract_config_tx_hash: string | null;
    }>(
      `SELECT owner_user_id, status, positive_vote_target, minimum_participation, reward_configuration_required,
        is_enabled, is_publicly_visible, contract_config_tx_hash
       FROM community_voting_campaigns WHERE project_id=$1`,
      [legacyProjectId],
    );
    assert.equal(linkedVotingDraft.rows.length, 1);
    assert.equal(linkedVotingDraft.rows[0].owner_user_id, "legacy-owner");
    assert.equal(linkedVotingDraft.rows[0].status, "draft");
    assert.equal(linkedVotingDraft.rows[0].positive_vote_target, 10_000);
    assert.equal(linkedVotingDraft.rows[0].minimum_participation, null);
    assert.equal(linkedVotingDraft.rows[0].reward_configuration_required, true);
    assert.equal(linkedVotingDraft.rows[0].is_enabled, false);
    assert.equal(linkedVotingDraft.rows[0].is_publicly_visible, false);
    assert.equal(linkedVotingDraft.rows[0].contract_config_tx_hash, null);
    const votingSettings = await client.query<{
      id: string;
      is_enabled: boolean;
      require_reward_campaign_for_new_listings: boolean;
      first_block: string | null;
    }>("SELECT id, is_enabled, require_reward_campaign_for_new_listings, first_block FROM community_voting_settings WHERE id='primary'");
    assert.deepEqual(votingSettings.rows, [{
      id: "primary",
      is_enabled: false,
      require_reward_campaign_for_new_listings: true,
      first_block: null,
    }]);
    const permitTable = await client.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema=$1 AND table_name='community_voting_vote_permits'",
      [namespace],
    );
    assert.equal(permitTable.rows.length, 1);
    await client.query("SAVEPOINT invalid_voting_target");
    await assert.rejects(
      client.query("UPDATE community_voting_campaigns SET positive_vote_target=0 WHERE project_id=$1", [legacyProjectId]),
      (error: { code?: string }) => error.code === "23514",
    );
    await client.query("ROLLBACK TO SAVEPOINT invalid_voting_target");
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
    const officialSetting = await client.query<{
      id: string;
      campaign_id: string | null;
      website: string;
      social_links: unknown[];
    }>("SELECT id, campaign_id, website, social_links FROM official_campaign_settings WHERE id='primary'");
    assert.equal(officialSetting.rows.length, 1);
    assert.equal(officialSetting.rows[0].campaign_id, null);
    assert.equal(officialSetting.rows[0].website, "");
    assert.deepEqual(officialSetting.rows[0].social_links, []);
    const seededFaqs = await client.query<{ question: string }>(
      "SELECT question FROM public_faqs WHERE seed_key LIKE 'launchpad-%' ORDER BY sort_order",
    );
    assert.equal(seededFaqs.rows.length, 12);
    const migratedSocial = await client.query<{ platform: string; url: string }>(
      "SELECT platform, url FROM official_social_accounts WHERE active=true ORDER BY sort_order",
    );
    assert.deepEqual(migratedSocial.rows, [{ platform: "x", url: "https://x.com/launchpad" }]);
    const communitySettings = await client.query<{
      public_enabled: boolean;
      notifications_per_minute: number;
      enabled_event_types: string[];
      minimum_interval_seconds: number;
      popup_duration_seconds: number;
      max_simultaneous_popups: number;
    }>(
      `INSERT INTO community_activity_settings (id) VALUES ('primary')
       RETURNING public_enabled, notifications_per_minute, enabled_event_types,
         minimum_interval_seconds, popup_duration_seconds, max_simultaneous_popups`,
    );
    assert.equal(communitySettings.rows[0].public_enabled, true);
    assert.equal(communitySettings.rows[0].notifications_per_minute, 1);
    assert.equal(communitySettings.rows[0].minimum_interval_seconds, 1);
    assert.equal(communitySettings.rows[0].popup_duration_seconds, 5);
    assert.equal(communitySettings.rows[0].max_simultaneous_popups, 1);
    assert.equal(communitySettings.rows[0].enabled_event_types.length, 8);
    await client.query("SAVEPOINT invalid_activity_settings");
    await assert.rejects(
      client.query("UPDATE community_activity_settings SET minimum_interval_seconds=0 WHERE id='primary'"),
      (error: { code?: string }) => error.code === "23514",
    );
    await client.query("ROLLBACK TO SAVEPOINT invalid_activity_settings");
    await client.query("SAVEPOINT invalid_activity_duration");
    await assert.rejects(
      client.query("UPDATE community_activity_settings SET popup_duration_seconds=8 WHERE id='primary'"),
      (error: { code?: string }) => error.code === "23514",
    );
    await client.query("ROLLBACK TO SAVEPOINT invalid_activity_duration");
    await client.query("SAVEPOINT invalid_activity_concurrency");
    await assert.rejects(
      client.query("UPDATE community_activity_settings SET max_simultaneous_popups=4 WHERE id='primary'"),
      (error: { code?: string }) => error.code === "23514",
    );
    await client.query("ROLLBACK TO SAVEPOINT invalid_activity_concurrency");
    await client.query("SAVEPOINT invalid_user_country_code");
    await assert.rejects(
      client.query("UPDATE app_users SET country_code='IND' WHERE clerk_user_id='legacy-owner'"),
      (error: { code?: string }) => error.code === "23514",
    );
    await client.query("ROLLBACK TO SAVEPOINT invalid_user_country_code");
    await client.query("SAVEPOINT invalid_activity_country_code");
    await assert.rejects(
      client.query(
        `INSERT INTO community_activities (event_type, country_code)
         VALUES ('user_joined', 'IND')`,
      ),
      (error: { code?: string }) => error.code === "23514",
    );
    await client.query("ROLLBACK TO SAVEPOINT invalid_activity_country_code");

    const officialTasks = [{
      id: "a6b0eef8-13cf-45e1-85d0-fbe34fb4eaf8",
      type: "other",
      name: "Official campaign action",
      instructions: "Complete the action configured by Admin.",
      url: null,
      rewardAmount: "0",
      required: true,
    }];
    const officialCampaign = await client.query<{ id: string }>(
      `INSERT INTO project_campaigns (
        project_id, owner_user_id, is_official, name, description, starts_at, ends_at, network,
        token_symbol, tasks, token_distribution_details, gas_payer, status, published_snapshot
      ) VALUES (
        NULL, $1, true, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, 'approved', $11::jsonb
      ) RETURNING id`,
      [
        "legacy-owner", "Airdrop Launchpad", "Official Airdrop Launchpad promotional campaign.",
        "2030-01-01T00:00:00.000Z", "2030-02-01T00:00:00.000Z", "Ethereum",
        "ALC", JSON.stringify(officialTasks), "Tokens require an attached campaign contract.",
        "user", JSON.stringify({ tasks: officialTasks }),
      ],
    );
    await client.query("UPDATE official_campaign_settings SET campaign_id=$1 WHERE id='primary'", [officialCampaign.rows[0].id]);
    const linkedSetting = await client.query<{ campaign_id: string }>(
      "SELECT campaign_id FROM official_campaign_settings WHERE id='primary'",
    );
    assert.equal(linkedSetting.rows[0].campaign_id, officialCampaign.rows[0].id);
    await client.query("SAVEPOINT duplicate_official_campaign");
    await assert.rejects(
      client.query(
        `INSERT INTO project_campaigns (
          project_id, owner_user_id, is_official, name, description, starts_at, ends_at, network,
          token_symbol, tasks, token_distribution_details, gas_payer
        ) VALUES (NULL, $1, true, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)`,
        [
          "legacy-owner", "Duplicate Official", "This campaign must not be duplicated.",
          "2030-01-01T00:00:00.000Z", "2030-02-01T00:00:00.000Z", "Ethereum",
          "ALC", JSON.stringify(officialTasks), "No token contract is attached.", "user",
        ],
      ),
    );
    await client.query("ROLLBACK TO SAVEPOINT duplicate_official_campaign");
    await client.query("UPDATE project_campaigns SET campaign_contract_address=$1 WHERE id=$2", ["campaign-contract-address", legacyCampaignId]);
    const savedContract = await client.query<{ campaign_contract_address: string }>(
      "SELECT campaign_contract_address FROM project_campaigns WHERE id=$1",
      [legacyCampaignId],
    );
    assert.equal(savedContract.rows[0].campaign_contract_address, "campaign-contract-address");

    await client.query(
      `INSERT INTO campaign_funding_monitor (
        campaign_id, total_deposited_tokens, total_allocated_tokens, total_distributed_tokens,
        current_contract_token_balance, reserved_token_balance, remaining_token_balance,
        estimated_remaining_participants, balance_status, gas_funding_status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [legacyCampaignId, "100", "25", "10", "90", "5", "85", "34", "low", "required"],
    );
    const fundingSnapshot = await client.query<{
      balance_status: string;
      estimated_remaining_participants: string;
      gas_funding_status: string;
    }>("SELECT balance_status, estimated_remaining_participants, gas_funding_status FROM campaign_funding_monitor WHERE campaign_id=$1", [legacyCampaignId]);
    assert.equal(fundingSnapshot.rows[0].balance_status, "low");
    assert.equal(fundingSnapshot.rows[0].estimated_remaining_participants, "34");
    assert.equal(fundingSnapshot.rows[0].gas_funding_status, "required");
    await client.query("SAVEPOINT invalid_funding_monitor_status");
    await assert.rejects(
      client.query("UPDATE campaign_funding_monitor SET balance_status='healthy' WHERE campaign_id=$1", [legacyCampaignId]),
      (error: { code?: string; constraint?: string }) => error.code === "23514" && error.constraint === "campaign_funding_monitor_balance_status_valid",
    );
    await client.query("ROLLBACK TO SAVEPOINT invalid_funding_monitor_status");

    await client.query("INSERT INTO foundation_installation (id, schema_version, environment) VALUES ($1,$2,$3)", ["primary", 13, "development"]);
    const result = await client.query("SELECT schema_version, environment, installed_at FROM foundation_installation WHERE id=$1", ["primary"]);
    assert.equal(result.rows[0].schema_version, 13);
    assert.ok(result.rows[0].installed_at instanceof Date);
    await client.query(
      "INSERT INTO app_users (clerk_user_id, email, normalized_email, email_verified_at) VALUES ($1,$2,$3,now())",
      ["clerk-user-a", "example@gmail.com", "example@gmail.com"],
    );
    assert.ok(legacyProjectId);
    await client.query("INSERT INTO project_likes (project_id,user_id) VALUES ($1,$2)", [legacyProjectId, "clerk-user-a"]);
    await client.query("SAVEPOINT duplicate_project_like");
    await assert.rejects(
      client.query("INSERT INTO project_likes (project_id,user_id) VALUES ($1,$2)", [legacyProjectId, "clerk-user-a"]),
      (error: { code?: string }) => error.code === "23505",
    );
    await client.query("ROLLBACK TO SAVEPOINT duplicate_project_like");
    await client.query("INSERT INTO project_views (project_id,user_id) VALUES ($1,$2)", [legacyProjectId, "clerk-user-a"]);
    await client.query("SAVEPOINT duplicate_project_view");
    await assert.rejects(
      client.query("INSERT INTO project_views (project_id,user_id) VALUES ($1,$2)", [legacyProjectId, "clerk-user-a"]),
      (error: { code?: string }) => error.code === "23505",
    );
    await client.query("ROLLBACK TO SAVEPOINT duplicate_project_view");
    await client.query("UPDATE app_users SET country_name='India' WHERE clerk_user_id='clerk-user-a'");
    const storedCountry = await client.query("SELECT country_name FROM app_users WHERE clerk_user_id='clerk-user-a'");
    assert.equal(storedCountry.rows[0].country_name, "India");
    await client.query("SAVEPOINT invalid_community_rate");
    await assert.rejects(
      client.query("INSERT INTO community_activity_settings (id, notifications_per_minute) VALUES ('primary', 4)"),
      (error: { code?: string; constraint?: string }) =>
        error.code === "23514" && error.constraint === "community_activity_settings_rate_valid",
    );
    await client.query("ROLLBACK TO SAVEPOINT invalid_community_rate");
    await client.query("SAVEPOINT invalid_community_event");
    await assert.rejects(
      client.query("INSERT INTO community_activities (event_type) VALUES ('simulated_claim')"),
      (error: { code?: string; constraint?: string }) =>
        error.code === "23514" && error.constraint === "community_activity_type_valid",
    );
    await client.query("ROLLBACK TO SAVEPOINT invalid_community_event");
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
    for (const userId of ["ref-level-1", "ref-level-2", "ref-level-3", "ref-level-4", "ref-level-5"]) {
      const email = `${userId}@example.org`;
      await client.query(
        "INSERT INTO app_users (clerk_user_id, email, normalized_email, email_verified_at) VALUES ($1,$2,$3,now())",
        [userId, email, email],
      );
    }
    for (const [userId, code] of [
      ["legacy-owner", "legacy-referral-code"],
      ["other-user", "other-referral-code"],
      ["ref-level-1", "referral-level-1"],
      ["ref-level-2", "referral-level-2"],
      ["ref-level-3", "referral-level-3"],
      ["ref-level-4", "referral-level-4"],
      ["ref-level-5", "referral-level-5"],
    ]) {
      await client.query("INSERT INTO referral_links (owner_user_id, code) VALUES ($1,$2)", [userId, code]);
    }
    for (const [referredUserId, referrerUserId, code] of [
      ["other-user", "legacy-owner", "legacy-referral-code"],
      ["ref-level-1", "legacy-owner", "legacy-referral-code"],
      ["ref-level-2", "ref-level-1", "referral-level-1"],
      ["ref-level-3", "ref-level-2", "referral-level-2"],
      ["ref-level-4", "ref-level-3", "referral-level-3"],
      ["ref-level-5", "ref-level-4", "referral-level-4"],
    ]) {
      await client.query(
        "INSERT INTO referral_relationships (referred_user_id, referrer_user_id, referral_code) VALUES ($1,$2,$3)",
        [referredUserId, referrerUserId, code],
      );
    }
    const directInvites = await client.query<{ total: number }>(
      "SELECT COUNT(*)::int AS total FROM referral_relationships WHERE referrer_user_id=$1",
      ["legacy-owner"],
    );
    assert.equal(directInvites.rows[0].total, 2);
    await client.query("SAVEPOINT referral_self_edge");
    await assert.rejects(
      client.query(
        "INSERT INTO referral_relationships (referred_user_id, referrer_user_id, referral_code) VALUES ($1,$1,$2)",
        ["other-user", "other-referral-code"],
      ),
      (error: { code?: string; constraint?: string }) =>
        error.code === "23514" && error.constraint === "referral_relationship_no_self",
    );
    await client.query("ROLLBACK TO SAVEPOINT referral_self_edge");

    const referredCompletion = await client.query<{ id: string }>(
      "INSERT INTO campaign_task_completions (campaign_id, user_clerk_id, task_id) VALUES ($1,$2,$3) RETURNING id",
      [legacyCampaignId, "ref-level-5", taskId],
    );
    for (const [level, beneficiaryUserId] of [
      [1, "ref-level-4"],
      [2, "ref-level-3"],
      [3, "ref-level-2"],
      [4, "ref-level-1"],
      [5, "legacy-owner"],
    ]) {
      await client.query(
        `INSERT INTO campaign_referral_rewards (
          campaign_id, referred_user_id, beneficiary_user_id, source_completion_id,
          level, reward_amount, token_symbol, status
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [legacyCampaignId, "ref-level-5", beneficiaryUserId, referredCompletion.rows[0].id, level, "50", "LEG", "accrued"],
      );
    }
    const referralTotal = await client.query<{ total: string; count: number }>(
      `SELECT SUM(reward_amount)::text AS total, COUNT(*)::int AS count
       FROM campaign_referral_rewards WHERE campaign_id=$1 AND referred_user_id=$2`,
      [legacyCampaignId, "ref-level-5"],
    );
    assert.equal(referralTotal.rows[0].total, "250.000000000000000000");
    assert.equal(referralTotal.rows[0].count, 5);
    await client.query("SAVEPOINT referral_duplicate_reward");
    await assert.rejects(
      client.query(
        `INSERT INTO campaign_referral_rewards (
          campaign_id, referred_user_id, beneficiary_user_id, source_completion_id,
          level, reward_amount, token_symbol, status
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [legacyCampaignId, "ref-level-5", "ref-level-4", referredCompletion.rows[0].id, 1, "50", "LEG", "accrued"],
      ),
      (error: { code?: string; constraint?: string }) =>
        error.code === "23505" && error.constraint === "campaign_referral_reward_per_user_level_unique",
    );
    await client.query("ROLLBACK TO SAVEPOINT referral_duplicate_reward");

    await client.query(
      "INSERT INTO campaign_task_completions (campaign_id, user_clerk_id, task_id) VALUES ($1,$2,$3)",
      [legacyCampaignId, "other-user", taskId],
    );
    const isolatedProgress = await client.query(
      "SELECT user_clerk_id FROM campaign_task_completions WHERE campaign_id=$1 AND task_id=$2",
      [legacyCampaignId, taskId],
    );
    assert.equal(isolatedProgress.rowCount, 3);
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
