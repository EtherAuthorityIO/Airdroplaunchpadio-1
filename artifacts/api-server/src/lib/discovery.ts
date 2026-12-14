import { eq } from "drizzle-orm";
import { db, platformSettings } from "@workspace/db";
import type { DiscoveryLabelSetting, DiscoveryRankingWeights, DiscoverySectionSetting } from "@workspace/db";
import type { DiscoverySectionKey, DiscoverySort, ProjectDiscoverySection } from "@workspace/api-zod";
import { BLOCKCHAIN_NETWORKS, getBlockchainNetwork } from "./blockchain";

export const DEFAULT_DISCOVERY_SECTIONS: DiscoverySectionSetting[] = [
  { key: "upcoming", title: "Upcoming Airdrops", enabled: true, displayOrder: 0, projectLimit: 6, sort: "automatic" },
  { key: "running", title: "Running Airdrops", enabled: true, displayOrder: 1, projectLimit: 6, sort: "automatic" },
  { key: "inactive", title: "Inactive Airdrops", enabled: true, displayOrder: 2, projectLimit: 6, sort: "automatic" },
  { key: "complete", title: "Completed Airdrops", enabled: true, displayOrder: 3, projectLimit: 6, sort: "automatic" },
];

export const DEFAULT_DISCOVERY_LABELS: DiscoveryLabelSetting[] = [
  { key: "featured", title: "Featured", enabled: true, assignment: "manual" },
  { key: "verified", title: "Verified", enabled: true, assignment: "manual" },
  { key: "upcoming", title: "Upcoming", enabled: true, assignment: "automatic" },
  { key: "testnet", title: "Testnet", enabled: true, assignment: "automatic" },
  { key: "mainnet", title: "Mainnet", enabled: true, assignment: "automatic" },
];

export const DEFAULT_PROJECT_DISCOVERY_SECTIONS: ProjectDiscoverySection[] = [
  { key: "e_voting", title: "E-Voting Airdrops", displayOrder: 0 },
  { key: "upcoming", title: "Upcoming Airdrops", displayOrder: 1 },
  { key: "running", title: "Running Airdrops", displayOrder: 2 },
  { key: "inactive", title: "Inactive Airdrops", displayOrder: 3 },
  { key: "completed", title: "Completed Airdrops", displayOrder: 4 },
];

export const DEFAULT_PROJECT_CATEGORIES = [
  "DeFi",
  "DEX & Trading",
  "Layer 1 Blockchain",
  "Layer 2 & Scaling",
  "Infrastructure",
  "AI & Blockchain",
  "Gaming & GameFi",
  "NFT",
  "Metaverse",
  "RWA",
  "Payments",
  "Wallet",
  "Staking & Restaking",
  "Cross-Chain & Bridges",
  "Oracle",
  "DAO & Governance",
  "SocialFi",
  "Meme Coins",
  "Exchange & CEX",
  "Stablecoin",
  "Privacy & Security",
  "Identity & Authentication",
  "Launchpad",
  "Developer Tools",
  "Other",
] as const;

export function resolveProjectCategories(configured?: readonly string[] | null): string[] {
  return configured?.length ? [...configured] : [...DEFAULT_PROJECT_CATEGORIES];
}

export const DEFAULT_DISCOVERY_WEIGHTS: DiscoveryRankingWeights = {
  participants: 20,
  likes: 15,
  uniqueVisitors: 15,
  completedTasks: 15,
  recentActivity: 15,
  popularity: 10,
  verifiedStatus: 10,
};

export type DiscoveryCampaignStatus = "upcoming" | "running" | "inactive" | "complete";

export function discoveryTextPreview(value: string, maxLength = 240): string {
  if (value.length <= maxLength) return value;
  const contentLength = Math.max(1, maxLength - 1);
  return `${value.slice(0, contentLength).trimEnd()}…`;
}

export function getDiscoveryStatus(input: {
  startsAt: Date;
  endsAt: Date;
  enabled: boolean;
  statusOverride?: "inactive" | "complete" | null;
  fundingCompletedAt?: Date | null;
}, now = new Date()): DiscoveryCampaignStatus {
  if (input.statusOverride === "inactive") return "inactive";
  if (input.statusOverride === "complete" || input.fundingCompletedAt || input.endsAt.getTime() <= now.getTime()) {
    return "complete";
  }
  if (!input.enabled) return "inactive";
  return input.startsAt.getTime() > now.getTime() ? "upcoming" : "running";
}

export function normalizeName(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}

export function isUniqueAdditionalNetworkList(
  items: Array<{ id: string; name: string }>,
): boolean {
  const builtInKeys = new Set(BLOCKCHAIN_NETWORKS.flatMap((network) => [
    network.id,
    network.name,
  ]).map(normalizeName));
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const item of items) {
    const id = normalizeName(item.id);
    const name = normalizeName(item.name);
    if (!id || !name || ids.has(id) || names.has(name) || builtInKeys.has(id) || builtInKeys.has(name)) return false;
    ids.add(id);
    names.add(name);
  }
  return true;
}

export function getAdditionalNetworkForListing(nameOrId: string, additionalNetworks: Array<{
  id: string;
  name: string;
  family: "evm" | "solana" | "tron" | "hyperliquid" | "bitcoin_utxo" | "stellar" | "near";
  chainId: string | null;
  addressFormat: "evm_hex" | "solana_base58" | "tron_base58" | "network_specific" | "bitcoin_script" | "stellar_strkey" | "near_account";
  integrationStatus: "configuration_required";
}> = []): { id: string; name: string } | undefined {
  const builtIn = getBlockchainNetwork(nameOrId);
  if (builtIn) return { id: builtIn.id, name: builtIn.name };
  const key = normalizeName(nameOrId);
  const custom = additionalNetworks.find((network) =>
    normalizeName(network.id) === key || normalizeName(network.name) === key,
  );
  return custom ? { id: custom.id, name: custom.name } : undefined;
}

export async function readDiscoverySettings(database: typeof db = db) {
  const [settings] = await database.select({
    categories: platformSettings.discoveryCategories,
    sections: platformSettings.discoverySections,
    labels: platformSettings.discoveryLabels,
    additionalNetworks: platformSettings.additionalNetworks,
    campaignSortMode: platformSettings.campaignSortMode,
    rankingMode: platformSettings.projectRankingMode,
    rankingWeights: platformSettings.rankingWeights,
    updatedAt: platformSettings.updatedAt,
  }).from(platformSettings).where(eq(platformSettings.id, "primary")).limit(1);

  const savedSections = new Map((settings?.sections ?? []).map((section) => [section.key, section]));
  const sections = DEFAULT_DISCOVERY_SECTIONS.map((defaults) => {
    const saved = savedSections.get(defaults.key);
    return {
      ...defaults,
      projectLimit: saved?.projectLimit ?? defaults.projectLimit,
      sort: saved?.sort ?? defaults.sort,
    };
  });
  const savedLabels = new Map((settings?.labels ?? []).map((label) => [label.key, label]));
  const labels = DEFAULT_DISCOVERY_LABELS.map((defaults) => ({
    ...defaults,
    title: savedLabels.get(defaults.key)?.title ?? defaults.title,
    enabled: savedLabels.get(defaults.key)?.enabled ?? defaults.enabled,
    assignment: savedLabels.get(defaults.key)?.assignment ?? defaults.assignment,
  }));

  return {
    categories: resolveProjectCategories(settings?.categories),
    sections,
    labels,
    projectSections: DEFAULT_PROJECT_DISCOVERY_SECTIONS,
    additionalNetworks: settings?.additionalNetworks ?? [],
    campaignSortMode: (settings?.campaignSortMode ?? "automatic") as "automatic" | "manual",
    rankingMode: (settings?.rankingMode ?? "automatic") as "automatic" | "manual" | "hybrid",
    rankingWeights: settings?.rankingWeights ?? DEFAULT_DISCOVERY_WEIGHTS,
    updatedAt: settings?.updatedAt ?? new Date(0),
  };
}

export function isValidRankingWeights(weights: DiscoveryRankingWeights): boolean {
  return Object.values(weights).every((weight) => Number.isInteger(weight) && weight >= 0)
    && Object.values(weights).reduce((sum, weight) => sum + weight, 0) === 100;
}

export function toDiscoverySort(value: string | undefined): DiscoverySort {
  const allowed: DiscoverySort[] = [
    "automatic",
    "latest",
    "recently_added",
    "recently_updated",
    "participants",
    "completions",
    "most_liked",
    "popular",
    "highest_rewards",
    "lowest_rewards",
    "hot",
    "trending",
    "featured",
  ];
  return allowed.includes(value as DiscoverySort) ? value as DiscoverySort : "automatic";
}

export function isSectionKey(value: string): value is DiscoverySectionKey {
  return DEFAULT_DISCOVERY_SECTIONS.some((section) => section.key === value);
}
