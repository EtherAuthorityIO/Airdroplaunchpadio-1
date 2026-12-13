import { getBlockchainNetwork } from "./blockchain";

const DAY_SECONDS = 24 * 60 * 60;
const WINDOW_SAMPLES = 24;
const MAX_TARGET = 2_147_483_647;
const RPC_TIMEOUT_MS = 12_000;
const CACHE_TTL_MS = 5 * 60 * 1_000;

interface PublicRpcNetworkConfig {
  url: string;
  chainId: bigint;
  nativeCurrency: string;
  source: string;
  estimatedBlocksPer24Hours: bigint;
  includeL1GasUsed?: boolean;
  includeL1Fee?: boolean;
  sampleConcurrency?: number;
  operatorFeeOracle?: { address: string; selector: string };
}

const publicRpcNetworks: Record<string, PublicRpcNetworkConfig> = {
  ethereum: { url: "https://ethereum.publicnode.com", chainId: 1n, nativeCurrency: "ETH", source: "PublicNode public RPC", estimatedBlocksPer24Hours: 7_200n },
  base: {
    url: "https://mainnet.base.org",
    chainId: 8453n,
    nativeCurrency: "ETH",
    source: "Base public RPC",
    estimatedBlocksPer24Hours: 43_200n,
    includeL1Fee: true,
    sampleConcurrency: 1,
    operatorFeeOracle: {
      address: "0x420000000000000000000000000000000000000F",
      // Base GasPriceOracle.getOperatorFee(uint256)
      selector: "0x275aedd2",
    },
  },
  "bnb-smart-chain": { url: "https://bsc-dataseed.binance.org", chainId: 56n, nativeCurrency: "BNB", source: "BNB public RPC", estimatedBlocksPer24Hours: 28_800n },
  "arbitrum-one": {
    url: "https://arbitrum.publicnode.com",
    chainId: 42161n,
    nativeCurrency: "ETH",
    source: "PublicNode public RPC",
    estimatedBlocksPer24Hours: 345_600n,
    includeL1GasUsed: true,
  },
  "polygon-pos": { url: "https://polygon.publicnode.com", chainId: 137n, nativeCurrency: "POL", source: "PublicNode public RPC", estimatedBlocksPer24Hours: 43_200n },
  avalanche: { url: "https://avalanche.publicnode.com", chainId: 43114n, nativeCurrency: "AVAX", source: "PublicNode public RPC", estimatedBlocksPer24Hours: 43_200n },
};

export function getPublicRpcNetworkConfig(networkNameOrId: string): PublicRpcNetworkConfig | undefined {
  const network = getBlockchainNetwork(networkNameOrId);
  return network ? publicRpcNetworks[network.id] : undefined;
}

export class CampaignGasEstimateUnavailable extends Error {
  constructor(
    public readonly code: "GAS_ESTIMATE_NETWORK_UNSUPPORTED" | "GAS_ESTIMATE_DATA_UNAVAILABLE",
    message: string,
    cause?: unknown,
  ) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "CampaignGasEstimateUnavailable";
  }
}

export interface CampaignGasEstimate {
  network: string;
  nativeCurrency: string;
  averageFeePerTransaction: string;
  estimatedTransactionCount: number;
  totalGasRequirement: string;
  dataWindowStart: string;
  dataWindowEnd: string;
  sampledBlockCount: number;
  sampledTransactionCount: number;
  dataSource: string;
}

interface JsonRpcResponse<T> {
  result?: T;
  error?: { code?: number; message?: string };
}

interface NetworkFeeObservation {
  network: string;
  nativeCurrency: string;
  averageFeeWei: string;
  dataWindowStart: string;
  dataWindowEnd: string;
  sampledBlockCount: number;
  sampledTransactionCount: number;
  dataSource: string;
}

interface RpcBlock {
  timestamp: string;
  transactions: string[];
}

interface RpcReceipt {
  gasUsed?: string;
  effectiveGasPrice?: string;
  gasUsedForL1?: string;
  l1Fee?: string;
  operatorFee?: string;
}

const cache = new Map<string, { expiresAt: number; value: NetworkFeeObservation }>();
const pending = new Map<string, Promise<NetworkFeeObservation>>();

function toQuantity(value: bigint): string {
  return `0x${value.toString(16)}`;
}

function parseQuantity(value: unknown): bigint {
  if (typeof value !== "string" || !/^0x[0-9a-f]+$/i.test(value)) {
    throw new Error("Invalid quantity returned by blockchain RPC.");
  }
  return BigInt(value);
}

function weiToNative(value: bigint): string {
  const scale = 10n ** 18n;
  const whole = value / scale;
  const fraction = (value % scale).toString().padStart(18, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

function ceilDivide(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

async function rpc<T>(url: string, method: string, params: unknown[]): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Public RPC returned HTTP ${response.status}.`);
  const payload = await response.json() as JsonRpcResponse<T>;
  if (payload.error || payload.result === undefined) {
    throw new Error(payload.error?.message ?? "Public RPC returned no result.");
  }
  return payload.result;
}

function isoFromSeconds(value: bigint): string {
  const milliseconds = Number(value * 1_000n);
  if (!Number.isSafeInteger(milliseconds)) throw new Error("Invalid block timestamp.");
  return new Date(milliseconds).toISOString();
}

async function calculate(
  networkName: string,
): Promise<NetworkFeeObservation> {
  const network = getBlockchainNetwork(networkName);
  const config = network ? publicRpcNetworks[network.id as keyof typeof publicRpcNetworks] : undefined;
  if (!network || !config) {
    throw new CampaignGasEstimateUnavailable(
      "GAS_ESTIMATE_NETWORK_UNSUPPORTED",
      `A free public 24-hour gas data source is not available for ${networkName}. No fee was estimated.`,
    );
  }

  try {
    const [reportedChainId, headHex] = await Promise.all([
      rpc<string>(config.url, "eth_chainId", []),
      rpc<string>(config.url, "eth_blockNumber", []),
    ]);
    if (parseQuantity(reportedChainId) !== config.chainId) {
      throw new Error("The configured public RPC resolved to a different network.");
    }
    const head = parseQuantity(headHex);
    const timestampCache = new Map<bigint, bigint>();
    const blockTimestamp = async (height: bigint): Promise<bigint> => {
      const cached = timestampCache.get(height);
      if (cached !== undefined) return cached;
      const block = await rpc<RpcBlock | null>(config.url, "eth_getBlockByNumber", [toQuantity(height), false]);
      if (!block) throw new Error("The public RPC did not return a block.");
      const timestamp = parseQuantity(block.timestamp);
      timestampCache.set(height, timestamp);
      return timestamp;
    };

    const headTimestamp = await blockTimestamp(head);
    const windowStartTimestamp = headTimestamp - BigInt(DAY_SECONDS);
    if (windowStartTimestamp <= 0n) throw new Error("The network does not have a complete 24-hour history.");

    let older = head > config.estimatedBlocksPer24Hours
      ? head - config.estimatedBlocksPer24Hours
      : 0n;
    let olderTimestamp = await blockTimestamp(older);
    let searchStep = config.estimatedBlocksPer24Hours;
    while (olderTimestamp > windowStartTimestamp && older > 0n) {
      searchStep *= 2n;
      older = head > searchStep ? head - searchStep : 0n;
      olderTimestamp = await blockTimestamp(older);
    }
    if (olderTimestamp > windowStartTimestamp) {
      throw new Error("The public RPC did not provide a complete 24-hour history.");
    }
    let newer = head;
    while (newer - older > 1n) {
      const middle = (older + newer) / 2n;
      if (await blockTimestamp(middle) < windowStartTimestamp) older = middle;
      else newer = middle;
    }
    const low = olderTimestamp === windowStartTimestamp ? older : newer;

    const actualStartTimestamp = await blockTimestamp(low);
    if (headTimestamp - actualStartTimestamp < 23n * 60n * 60n) {
      throw new Error("The public RPC did not provide a complete 24-hour sample window.");
    }
    const sampledHeights = Array.from({ length: WINDOW_SAMPLES }, (_, index) =>
      low + ((head - low) * BigInt(index)) / BigInt(WINDOW_SAMPLES - 1),
    ).filter((height, index, values) => values.indexOf(height) === index);

    let totalFeeWei = 0n;
    let sampledTransactionCount = 0;
    let sampledBlockCount = 0;
    const sampleConcurrency = config.sampleConcurrency ?? 4;
    for (let offset = 0; offset < sampledHeights.length; offset += sampleConcurrency) {
      const batch = sampledHeights.slice(offset, offset + sampleConcurrency);
      const results = await Promise.all(batch.map(async (height) => {
        try {
          const blockTag = toQuantity(height);
          const [block, receipts] = await Promise.all([
            rpc<RpcBlock | null>(config.url, "eth_getBlockByNumber", [blockTag, false]),
            rpc<RpcReceipt[]>(config.url, "eth_getBlockReceipts", [blockTag]),
          ]);
          if (!block || !Array.isArray(block.transactions) || !Array.isArray(receipts)
            || block.transactions.length !== receipts.length) {
            return null;
          }
          if (config.operatorFeeOracle && receipts.some((receipt) => !receipt.gasUsed)) return null;
          if (config.operatorFeeOracle && receipts.length > 0) {
            const hasIncompleteOperatorFeeData = receipts.some(
              (receipt) => typeof receipt.operatorFee !== "string",
            );
            const maximumGasUsed = receipts.reduce(
              (maximum, receipt) => {
                const gasUsed = parseQuantity(receipt.gasUsed);
                return gasUsed > maximum ? gasUsed : maximum;
              },
              0n,
            );
            const operatorFeeAtMaximumGas = await rpc<string>(config.url, "eth_call", [{
              to: config.operatorFeeOracle.address,
              data: `${config.operatorFeeOracle.selector}${toQuantity(maximumGasUsed).slice(2).padStart(64, "0")}`,
            }, blockTag]);
            if (parseQuantity(operatorFeeAtMaximumGas) > 0n
              && hasIncompleteOperatorFeeData) return null;
            if (hasIncompleteOperatorFeeData && receipts.some(
              (receipt) => typeof receipt.operatorFee === "string"
                && parseQuantity(receipt.operatorFee) > 0n,
            )) return null;
          }
          let blockFeeWei = 0n;
          let blockReceiptCount = 0;
          for (const receipt of receipts) {
            if (!receipt.gasUsed || !receipt.effectiveGasPrice) return null;
            if (config.includeL1GasUsed && !receipt.gasUsedForL1) return null;
            if (config.includeL1Fee && !receipt.l1Fee) return null;
            const gasUsed = parseQuantity(receipt.gasUsed)
              + (config.includeL1GasUsed ? parseQuantity(receipt.gasUsedForL1) : 0n);
            blockFeeWei += gasUsed * parseQuantity(receipt.effectiveGasPrice)
              + (config.includeL1Fee ? parseQuantity(receipt.l1Fee) : 0n)
              + (receipt.operatorFee ? parseQuantity(receipt.operatorFee) : 0n);
            blockReceiptCount += 1;
          }
          return { blockFeeWei, blockReceiptCount };
        } catch {
          return null;
        }
      }));
      for (const result of results) {
        if (!result) continue;
        totalFeeWei += result.blockFeeWei;
        sampledTransactionCount += result.blockReceiptCount;
        sampledBlockCount += 1;
      }
    }

    if (sampledTransactionCount === 0 || sampledBlockCount < Math.ceil(WINDOW_SAMPLES * 0.75)) {
      throw new Error("The public RPC returned too little transaction history.");
    }

    const averageFeeWei = ceilDivide(totalFeeWei, BigInt(sampledTransactionCount));
    return {
      network: network.name,
      nativeCurrency: config.nativeCurrency,
      averageFeeWei: averageFeeWei.toString(),
      dataWindowStart: isoFromSeconds(actualStartTimestamp),
      dataWindowEnd: isoFromSeconds(headTimestamp),
      sampledBlockCount,
      sampledTransactionCount,
      dataSource: config.source,
    };
  } catch (error) {
    throw new CampaignGasEstimateUnavailable(
      "GAS_ESTIMATE_DATA_UNAVAILABLE",
      `Current 24-hour fee data is unavailable from the free public RPC for ${network.name}. No fee was invented.`,
      error,
    );
  }
}

export async function estimateCampaignGas(
  network: string,
  promotionTarget: number,
): Promise<CampaignGasEstimate> {
  if (!Number.isSafeInteger(promotionTarget) || promotionTarget < 1 || promotionTarget > MAX_TARGET) {
    throw new CampaignGasEstimateUnavailable(
      "GAS_ESTIMATE_DATA_UNAVAILABLE",
      "Enter a valid positive promotion target before calculating gas.",
    );
  }
  const key = getBlockchainNetwork(network)?.id ?? network.trim().toLocaleLowerCase();
  let observation = cache.get(key);
  if (!observation || observation.expiresAt <= Date.now()) {
    const existing = pending.get(key);
    const operation = existing ?? calculate(network)
      .then((value) => {
        cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, value });
        return value;
      })
      .finally(() => pending.delete(key));
    if (!existing) pending.set(key, operation);
    observation = { expiresAt: 0, value: await operation };
  }

  const averageFeeWei = BigInt(observation.value.averageFeeWei);
  const estimatedTransactionCount = promotionTarget * 2;
  const totalGasWei = ceilDivide(averageFeeWei * BigInt(estimatedTransactionCount) * 120n, 100n);
  return {
    network: observation.value.network,
    nativeCurrency: observation.value.nativeCurrency,
    averageFeePerTransaction: weiToNative(averageFeeWei),
    estimatedTransactionCount,
    totalGasRequirement: weiToNative(totalGasWei),
    dataWindowStart: observation.value.dataWindowStart,
    dataWindowEnd: observation.value.dataWindowEnd,
    sampledBlockCount: observation.value.sampledBlockCount,
    sampledTransactionCount: observation.value.sampledTransactionCount,
    dataSource: observation.value.dataSource,
  };
}
