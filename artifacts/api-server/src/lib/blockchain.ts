export const BLOCKCHAIN_NETWORKS = [
  { id: "ethereum", name: "Ethereum", family: "evm", chainId: "1", addressFormat: "evm_hex", integrationStatus: "configuration_required" },
  { id: "solana", name: "Solana", family: "solana", chainId: null, addressFormat: "solana_base58", integrationStatus: "configuration_required" },
  { id: "base", name: "Base", family: "evm", chainId: "8453", addressFormat: "evm_hex", integrationStatus: "configuration_required" },
  { id: "tron", name: "TRON", family: "tron", chainId: null, addressFormat: "tron_base58", integrationStatus: "configuration_required" },
  { id: "bnb-smart-chain", name: "BNB Smart Chain", family: "evm", chainId: "56", addressFormat: "evm_hex", integrationStatus: "configuration_required" },
  { id: "hyperliquid", name: "Hyperliquid", family: "evm", chainId: "999", addressFormat: "evm_hex", integrationStatus: "configuration_required" },
  { id: "bitcoin", name: "Bitcoin", family: "bitcoin_utxo", chainId: null, addressFormat: "bitcoin_script", integrationStatus: "configuration_required" },
  { id: "arbitrum-one", name: "Arbitrum One", family: "evm", chainId: "42161", addressFormat: "evm_hex", integrationStatus: "configuration_required" },
  { id: "robinhood", name: "Robinhood", family: "evm", chainId: "4663", addressFormat: "evm_hex", integrationStatus: "configuration_required" },
  { id: "monad", name: "Monad", family: "evm", chainId: "143", addressFormat: "evm_hex", integrationStatus: "configuration_required" },
  { id: "polygon-pos", name: "Polygon PoS", family: "evm", chainId: "137", addressFormat: "evm_hex", integrationStatus: "configuration_required" },
  { id: "ink", name: "Ink", family: "evm", chainId: "57073", addressFormat: "evm_hex", integrationStatus: "configuration_required" },
  { id: "avalanche", name: "Avalanche", family: "evm", chainId: "43114", addressFormat: "evm_hex", integrationStatus: "configuration_required" },
  { id: "stellar", name: "Stellar", family: "stellar", chainId: null, addressFormat: "stellar_strkey", integrationStatus: "configuration_required" },
  { id: "near-protocol", name: "NEAR Protocol", family: "near", chainId: null, addressFormat: "near_account", integrationStatus: "configuration_required" },
] as const;

export type BlockchainNetwork = (typeof BLOCKCHAIN_NETWORKS)[number];
export type BlockchainNetworkId = BlockchainNetwork["id"];
export type BlockchainNetworkFamily = BlockchainNetwork["family"];

const aliases: Record<string, BlockchainNetworkId> = {
  "avalanche c chain": "avalanche",
  "bsc": "bnb-smart-chain",
  "bnb chain": "bnb-smart-chain",
  "binance smart chain": "bnb-smart-chain",
  "arbitrum": "arbitrum-one",
  "hyperliquid l1": "hyperliquid",
  "near": "near-protocol",
  "polygon": "polygon-pos",
  "robinhood chain": "robinhood",
  "tron mainnet": "tron",
};

function normalizeKey(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}

export function getBlockchainNetwork(value: string): BlockchainNetwork | undefined {
  const key = normalizeKey(value);
  const aliasedId = aliases[key];
  return BLOCKCHAIN_NETWORKS.find((network) =>
    network.id === aliasedId
      || normalizeKey(network.id) === key
      || normalizeKey(network.name) === key,
  );
}

export interface BlockchainAdapter {
  readonly networkId: BlockchainNetworkId;
  readNativeBalance(address: string): Promise<string>;
  readTokenBalance(contractAddress: string, address: string): Promise<string>;
  verifyTransaction(transactionHash: string): Promise<"pending" | "confirmed" | "failed">;
  readCampaignFundingMetrics?(input: {
    campaignContractAddress: string;
    tokenContractAddress: string;
  }): Promise<{
    totalDepositedTokens: string | null;
    totalAllocatedTokens: string | null;
    totalDistributedTokens: string | null;
    gasFundingStatus: "sufficient" | "required" | "unknown";
  }>;
}

export class BlockchainAdapterUnavailable extends Error {
  readonly code = "BLOCKCHAIN_ADAPTER_NOT_CONFIGURED";

  constructor(networkName: string) {
    super(`Blockchain integration for ${networkName} is not configured. No transaction was submitted or verified.`);
    this.name = "BlockchainAdapterUnavailable";
  }
}

const adapters: Partial<Record<BlockchainNetworkId, BlockchainAdapter>> = {};

export function registerBlockchainAdapter(adapter: BlockchainAdapter): () => void {
  const network = getBlockchainNetwork(adapter.networkId);
  if (!network) throw new Error(`Unsupported blockchain network: ${adapter.networkId}`);
  if (adapters[network.id] && adapters[network.id] !== adapter) {
    throw new Error(`A blockchain adapter is already registered for ${network.name}.`);
  }
  adapters[network.id] = adapter;
  return () => {
    if (adapters[network.id] === adapter) delete adapters[network.id];
  };
}

export function requireBlockchainAdapter(networkNameOrId: string): BlockchainAdapter {
  const network = getBlockchainNetwork(networkNameOrId);
  if (!network) throw new Error(`Unsupported blockchain network: ${networkNameOrId}`);
  const adapter = adapters[network.id];
  if (!adapter) throw new BlockchainAdapterUnavailable(network.name);
  return adapter;
}
