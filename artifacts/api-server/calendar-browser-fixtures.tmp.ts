// TEMPORARY test-fixture helper for the NEW calendar browser test. Delete after cleanup.
import { readFile, writeFile, unlink } from "node:fs/promises";
import { clerkClient } from "@clerk/express";
import { eq, inArray } from "drizzle-orm";
import { appUsers, db, pool, projectCampaigns, projects } from "@workspace/db";
import { normalizeEmailAddress } from "./src/lib/email-address";

const FILE = "/tmp/calendar-browser-fixtures.json";
const [mode, arg1, arg2] = process.argv.slice(2);

async function preseed(email: string, suffix: string) {
  const list: any = await clerkClient.users.getUserList({ emailAddress: [email] });
  const users = Array.isArray(list) ? list : list.data;
  if (!users || users.length !== 1) throw new Error(`expected exactly one Clerk user for generated email, got ${users?.length}`);
  const clerkUserId: string = users[0].id;
  const [existing] = await db.select().from(appUsers).where(eq(appUsers.clerkUserId, clerkUserId));
  if (existing) throw new Error("app_users row already exists for generated user; aborting");
  const now = new Date();
  await db.insert(appUsers).values({
    clerkUserId, email, normalizedEmail: normalizeEmailAddress(email), emailVerifiedAt: now,
    countryName: "India", countryCode: "IN", role: "admin", status: "active",
  });
  const projectName = `Calendar Browser Test ${suffix} Project`;
  const [project] = await db.insert(projects).values({
    ownerUserId: clerkUserId, name: projectName, description: "Temporary calendar browser test project fixture.",
    companyName: `Calendar Browser Test ${suffix} Company`, tokenName: "Calendar Browser Test Token", tokenSymbol: "CBT",
    tokenDetails: "Test fixture only", tokenContractAddress: "", network: "Ethereum",
    smartContractDetails: "Not attached (test fixture)", website: "https://example.org",
    isEnabled: true, isLocked: false, isPubliclyVisible: true, status: "approved", version: 1, approvedVersion: 1,
    reviewedAt: now, publishedSnapshot: {
      name: projectName, description: "Temporary calendar browser test project fixture.", companyName: `Calendar Browser Test ${suffix} Company`,
      category: null, logoPath: null, bannerPath: null, projectImages: [], tokenName: "Calendar Browser Test Token", tokenSymbol: "CBT",
      tokenDetails: "Test fixture only", tokenContractAddress: "", network: "Ethereum", smartContractDetails: "Not attached (test fixture)",
      website: "https://example.org", documentationUrl: null, socialLinks: [], additionalInformation: null,
    },
  }).returning();
  const specs: Array<{ key: string; status: string; start: string; end: string; network: string; type: "testnet" | "mainnet";
    enabled: boolean; override: "inactive" | null; claim: "live" | "not_started" | "closed"; claimUrl: string | null }> = [];
  const upcomingCount = 23;
  for (let i = 0; i < upcomingCount; i++) {
    let start: string, end: string;
    if (i < 4) { start = `2026-12-15T${String(6 + i * 4).padStart(2, "0")}:00:00Z`; end = "2026-12-30T23:00:00Z"; }
    else if (i === 4) { start = "2026-12-18T09:00:00Z"; end = "2026-12-18T18:00:00Z"; }
    else { start = `2026-12-${String(10 + (i % 10)).padStart(2, "0")}T12:00:00Z`; end = `2026-12-${28 + (i % 4)}T12:00:00Z`; }
    const claim = i === 0 ? "live" : i === 1 ? "closed" : "not_started";
    specs.push({ key: `upcoming-${String(i + 1).padStart(2, "0")}`, status: "upcoming", start, end,
      network: ["Ethereum", "Base", "Solana"][i % 3]!, type: i % 2 === 0 ? "testnet" : "mainnet", enabled: true, override: null,
      claim, claimUrl: claim === "live" ? "https://example.org/claim" : null });
  }
  specs.push(
    { key: "running-01", status: "running", start: "2026-12-01T00:00:00Z", end: "2026-12-31T23:59:00Z", network: "Ethereum", type: "testnet", enabled: true, override: null, claim: "not_started", claimUrl: null },
    { key: "running-02", status: "running", start: "2026-12-03T00:00:00Z", end: "2026-12-20T00:00:00Z", network: "Base", type: "mainnet", enabled: true, override: null, claim: "not_started", claimUrl: null },
    { key: "complete-01", status: "complete", start: "2026-12-01T00:00:00Z", end: "2026-12-03T00:00:00Z", network: "Ethereum", type: "mainnet", enabled: true, override: null, claim: "not_started", claimUrl: null },
    { key: "complete-02", status: "complete", start: "2026-12-02T00:00:00Z", end: "2026-12-04T12:00:00Z", network: "Solana", type: "testnet", enabled: true, override: null, claim: "closed", claimUrl: null },
    { key: "inactive-01", status: "inactive", start: "2026-12-12T00:00:00Z", end: "2026-12-25T00:00:00Z", network: "Ethereum", type: "testnet", enabled: true, override: "inactive", claim: "not_started", claimUrl: null },
    { key: "inactive-02", status: "inactive", start: "2026-12-13T00:00:00Z", end: "2026-12-26T00:00:00Z", network: "Base", type: "mainnet", enabled: false, override: null, claim: "not_started", claimUrl: null },
  );
  const rows = specs.map((s, i) => ({
    projectId: project!.id, ownerUserId: clerkUserId, isOfficial: false,
    name: `Calendar Browser Test ${suffix} Campaign ${s.key}`,
    description: `Temporary calendar browser test campaign (${s.status}). Test fixture only.`,
    startsAt: new Date(s.start), endsAt: new Date(s.end), network: s.network, airdropType: s.type,
    tokenSymbol: "CBT", tokenDistributionDetails: "Test fixture only", gasPayer: "project_owner",
    displayOrder: i, statusOverride: s.override, calendarEnabled: true,
    calendarShortDescription: `Calendar Browser Test ${suffix} short info ${s.key}`,
    calendarClaimStatus: s.claim, calendarClaimUrl: s.claimUrl,
    status: "approved", isEnabled: s.enabled, isLocked: false, reviewedAt: now,
    publishedSnapshot: {
      name: `Calendar Browser Test ${suffix} Campaign ${s.key}`,
      description: `Temporary calendar browser test campaign (${s.status}). Test fixture only.`,
      startsAt: new Date(s.start).toISOString(), endsAt: new Date(s.end).toISOString(),
      network: s.network, airdropType: s.type,
    },
  }));
  const inserted = await db.insert(projectCampaigns).values(rows).returning({ id: projectCampaigns.id, name: projectCampaigns.name });
  const out = { suffix, email, clerkUserId, projectId: project!.id, projectName, campaignIds: inserted.map((r) => r.id), campaignCount: inserted.length };
  await writeFile(FILE, JSON.stringify(out, null, 2));
  return { suffix, clerkUserIdPrefix: clerkUserId.slice(0, 10), projectId: project!.id, campaignCount: inserted.length, campaignStatusCounts: specs.reduce((m: any, s) => (m[s.status] = (m[s.status] || 0) + 1, m), {}) };
}

async function setRole(role: string) {
  const f = JSON.parse(await readFile(FILE, "utf8"));
  const allowed = ["admin", "super_admin", "user"];
  if (!allowed.includes(role)) throw new Error("role not allowed for fixture user");
  const r = await db.update(appUsers).set({ role: role as any }).where(eq(appUsers.clerkUserId, f.clerkUserId)).returning({ role: appUsers.role });
  return r;
}

async function cleanup() {
  let f: any;
  try { f = JSON.parse(await readFile(FILE, "utf8")); } catch { return "no fixture file"; }
  const ids: string[] = f.campaignIds;
  const pgRun = async (sql: string, params: unknown[]) => {
    const r = await pool.query(sql, params);
    return r.rowCount;
  };
  const report: Record<string, unknown> = {};
  const tableExists = async (t: string) => (await pool.query("SELECT to_regclass($1) AS r", [`public.${t}`])).rows[0].r !== null;
  for (const [t, col, type] of [
    ["campaign_claims", "campaign_id", "uuid"], ["campaign_funding_monitor", "campaign_id", "uuid"],
    ["campaign_task_progress", "campaign_id", "uuid"], ["referrals", "campaign_id", "uuid"],
    ["community_activity", "campaign_id", "uuid"], ["admin_activity", "target_id", "text"],
  ] as const) {
    if (!(await tableExists(t))) { report[t] = "table missing"; continue; }
    const colCheck = await pool.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name=$2", [t, col]);
    if (colCheck.rowCount === 0) { report[t] = "column missing"; continue; }
    report[t] = await pgRun(`DELETE FROM "${t}" WHERE "${col}" = ANY($1::${type}[])`, [type === "uuid" ? ids : ids.map(String)]);
  }
  report.community_activity_actor = await pgRun(`DELETE FROM community_activity WHERE actor_user_id = $1`, [f.clerkUserId]).catch((e: Error) => e.message);
  report.projectCampaigns = await pgRun(`DELETE FROM project_campaigns WHERE id = ANY($1::uuid[])`, [ids]);
  report.projects = await pgRun(`DELETE FROM projects WHERE id = $1`, [f.projectId]);
  report.appUsers = await pgRun(`DELETE FROM app_users WHERE clerk_user_id = $1 AND email = $2`, [f.clerkUserId, f.email]);
  const left = await pool.query(`SELECT (SELECT count(*) FROM project_campaigns WHERE id = ANY($1::uuid[])) AS campaigns, (SELECT count(*) FROM projects WHERE id=$2) AS projects, (SELECT count(*) FROM app_users WHERE clerk_user_id=$3) AS users`, [ids, f.projectId, f.clerkUserId]);
  report.remaining = left.rows[0];
  if (left.rows[0].campaigns === "0" && left.rows[0].projects === "0" && left.rows[0].users === "0") {
    await unlink(FILE).catch(() => {});
  }
  return report;
}

async function main() {
  if (mode === "preseed") return preseed(arg1!, arg2!);
  if (mode === "role") return setRole(arg1!);
  if (mode === "cleanup") return cleanup();
  if (mode === "repair-snapshots") {
    // Align ONLY this fixture's campaign snapshots with the shape the real publish path writes (campaignInputFromRow).
    const f = JSON.parse(await readFile(FILE, "utf8"));
    const r = await pool.query(
      `UPDATE project_campaigns SET published_snapshot = published_snapshot || jsonb_build_object(
         'tasks', '[]'::jsonb, 'referralRewardAmount', '0', 'referralRewardDetails', NULL::text,
         'campaignContractAddress', NULL::text, 'tokenDistributionDetails', 'Test fixture only', 'gasPayer', 'project_owner')
       WHERE id = ANY($1::uuid[]) AND owner_user_id = $2`, [f.campaignIds, f.clerkUserId]);
    // Project response schema requires tokenContractAddress min(1); use an obviously fake, non-address test placeholder on OUR project only.
    const p = await pool.query(
      `UPDATE projects SET token_contract_address = 'TEST-FIXTURE-NO-CONTRACT',
         published_snapshot = published_snapshot || '{"tokenContractAddress":"TEST-FIXTURE-NO-CONTRACT"}'::jsonb
       WHERE id = $1 AND owner_user_id = $2`, [f.projectId, f.clerkUserId]);
    return { updatedCampaigns: r.rowCount, updatedProject: p.rowCount };
  }
  if (mode === "lookup") {
    const f = JSON.parse(await readFile(FILE, "utf8"));
    const [u] = await db.select({ role: appUsers.role, status: appUsers.status, countryCode: appUsers.countryCode, emailVerifiedAt: appUsers.emailVerifiedAt }).from(appUsers).where(eq(appUsers.clerkUserId, f.clerkUserId));
    return u;
  }
  throw new Error("unknown mode");
}

main()
  .then((r) => { console.log(JSON.stringify(r, null, 2)); })
  .catch((e) => { console.error("FIXTURE_ERROR", e?.message ?? e); process.exitCode = 1; })
  .finally(() => pool.end());
