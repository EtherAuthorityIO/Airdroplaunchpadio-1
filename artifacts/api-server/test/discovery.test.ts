import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_DISCOVERY_LABELS,
  DEFAULT_DISCOVERY_SECTIONS,
  DEFAULT_PROJECT_DISCOVERY_SECTIONS,
  DEFAULT_DISCOVERY_WEIGHTS,
  DEFAULT_PROJECT_CATEGORIES,
  discoveryTextPreview,
  getAdditionalNetworkForListing,
  getDiscoveryStatus,
  isUniqueAdditionalNetworkList,
  isValidRankingWeights,
  normalizeName,
  resolveProjectCategories,
  toDiscoverySort,
} from "../src/lib/discovery";
import { GetAdminDiscoverySettingsResponse, ListDiscoveryCampaignsQueryParams } from "@workspace/api-zod";

const now = new Date("2026-12-05T00:00:00.000Z");

test("project categories default to the selectable owner-listing set when none are configured", () => {
  assert.equal(DEFAULT_PROJECT_CATEGORIES.length, 25);
  assert.deepEqual(resolveProjectCategories([]), [...DEFAULT_PROJECT_CATEGORIES]);
  assert.deepEqual(resolveProjectCategories(["Custom Category"]), ["Custom Category"]);
});

test("campaign discovery status respects manual overrides, funding completion, and campaign dates", () => {
  const base = {
    startsAt: new Date("2026-12-04T00:00:00.000Z"),
    endsAt: new Date("2026-12-06T00:00:00.000Z"),
    enabled: true,
  };
  assert.equal(getDiscoveryStatus(base, now), "running");
  assert.equal(getDiscoveryStatus({ ...base, startsAt: new Date("2026-12-06T00:00:00.000Z") }, now), "upcoming");
  assert.equal(getDiscoveryStatus({ ...base, enabled: false }, now), "inactive");
  assert.equal(getDiscoveryStatus({ ...base, statusOverride: "inactive" }, now), "inactive");
  assert.equal(getDiscoveryStatus({ ...base, statusOverride: "complete" }, now), "complete");
  assert.equal(getDiscoveryStatus({ ...base, fundingCompletedAt: now }, now), "complete");
  assert.equal(getDiscoveryStatus({ ...base, endsAt: now }, now), "complete");
});

test("discovery ranking weights must total 100 and remain non-negative integers", () => {
  assert.equal(isValidRankingWeights(DEFAULT_DISCOVERY_WEIGHTS), true);
  assert.equal(isValidRankingWeights({ ...DEFAULT_DISCOVERY_WEIGHTS, likes: -1 }), false);
  assert.equal(isValidRankingWeights({ ...DEFAULT_DISCOVERY_WEIGHTS, likes: 15.5 }), false);
  assert.equal(isValidRankingWeights({ ...DEFAULT_DISCOVERY_WEIGHTS, likes: 14 }), false);
});

test("popular discovery sorting is recognized while unknown values fail to automatic", () => {
  assert.equal(toDiscoverySort("popular"), "popular");
  assert.equal(toDiscoverySort("not-a-sort"), "automatic");
});

test("public project discovery always exposes E-Voting first and the four lifecycle categories", () => {
  assert.deepEqual(DEFAULT_PROJECT_DISCOVERY_SECTIONS.map(({ key }) => key), [
    "e_voting",
    "upcoming",
    "running",
    "inactive",
    "completed",
  ]);
  assert.deepEqual(DEFAULT_DISCOVERY_SECTIONS.map(({ key }) => key), [
    "upcoming",
    "running",
    "inactive",
    "complete",
  ]);
  assert.equal(DEFAULT_DISCOVERY_SECTIONS.some(({ key }) => ["featured", "hot", "latest", "claim_live", "trending"].includes(key)), false);
  assert.equal(DEFAULT_DISCOVERY_LABELS.some(({ key }) => ["hot", "latest", "claim_live", "trending"].includes(key)), false);
});

test("campaign list descriptions are bounded without changing short descriptions", () => {
  const short = "A concise campaign summary.";
  assert.equal(discoveryTextPreview(short), short);
  const long = `${"A".repeat(239)}  and further detail`;
  const preview = discoveryTextPreview(long);
  assert.equal(preview.length, 240);
  assert.equal(preview.endsWith("…"), true);
});

test("discovery query contract accepts combined filters, custom dates and bounded pagination", () => {
  const parsed = ListDiscoveryCampaignsQueryParams.safeParse({
    status: "running",
    airdropTypes: ["mainnet"],
    networks: ["Ethereum"],
    categories: ["Infrastructure"],
    company: "Example",
    token: "EXT",
    verified: true,
    featured: true,
    claimLive: true,
    activeTasks: true,
    startFrom: new Date("2026-12-01T00:00:00.000Z"),
    endTo: new Date("2026-12-31T23:59:59.999Z"),
    minimumReward: "1.5",
    maximumReward: "50",
    sort: "popular",
    page: "2",
    pageSize: "6",
  });
  assert.equal(parsed.success, true);
  assert.equal(parsed.data?.page, 2);
  assert.equal(parsed.data?.pageSize, 6);
  assert.equal(ListDiscoveryCampaignsQueryParams.safeParse({ section: "inactive" }).success, true);
  assert.equal(ListDiscoveryCampaignsQueryParams.safeParse({ section: "claim_live" }).success, false);
  assert.equal(ListDiscoveryCampaignsQueryParams.safeParse({ page: "0", pageSize: "51" }).success, false);
  assert.equal(ListDiscoveryCampaignsQueryParams.safeParse({ sort: "not-a-sort" }).success, false);
});

test("additional networks cannot duplicate each other or built-in chains", () => {
  assert.equal(isUniqueAdditionalNetworkList([{ id: "acme-chain", name: "Acme Chain" }]), true);
  assert.equal(isUniqueAdditionalNetworkList([
    { id: "acme-chain", name: "Acme Chain" },
    { id: "acme-chain", name: "Acme Chain Two" },
  ]), false);
  assert.equal(isUniqueAdditionalNetworkList([{ id: "bnb-smart-chain", name: "Other" }]), false);
  assert.equal(isUniqueAdditionalNetworkList([{ id: "other", name: "ethereum" }]), false);
  assert.equal(normalizeName("  BNB_Smart-Chain  "), "bnb smart chain");
});

test("configured network IDs and names resolve for listing without implying chain support", () => {
  const configured = [{
    id: "acme-chain",
    name: "Acme Chain",
    family: "evm" as const,
    chainId: "98765",
    addressFormat: "evm_hex" as const,
    integrationStatus: "configuration_required" as const,
  }];
  assert.deepEqual(getAdditionalNetworkForListing("acme-chain", configured), { id: "acme-chain", name: "Acme Chain" });
  assert.deepEqual(getAdditionalNetworkForListing("Acme Chain", configured), { id: "acme-chain", name: "Acme Chain" });
  assert.equal(getAdditionalNetworkForListing("unknown-chain", configured), undefined);
});

test("Admin discovery settings expose automatic/manual campaign sorting as a persisted choice", () => {
  const settings = {
    categories: [],
    sections: DEFAULT_DISCOVERY_SECTIONS,
    labels: DEFAULT_DISCOVERY_LABELS,
    projectSections: DEFAULT_PROJECT_DISCOVERY_SECTIONS,
    additionalNetworks: [],
    rankingMode: "automatic",
    campaignSortMode: "manual",
    rankingWeights: DEFAULT_DISCOVERY_WEIGHTS,
    rankingHistory: [],
  };
  assert.equal(GetAdminDiscoverySettingsResponse.safeParse(settings).success, true);
  assert.equal(GetAdminDiscoverySettingsResponse.safeParse({
    ...settings,
    campaignSortMode: "invalid",
  }).success, false);
});
